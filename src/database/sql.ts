import { normalizeIsValue, type Filter, type FilterGroup } from "./filters";
import type { Selection } from "./selection";

/** A foreign key between two tables of one schema. */
export interface ForeignKey {
  readonly fromTable: string;
  readonly fromColumns: readonly string[];
  readonly toTable: string;
  readonly toColumns: readonly string[];
  /** The referencing columns are unique, so at most one row points at each target. */
  readonly unique: boolean;
}

export interface Ordering {
  readonly column: string;
  readonly ascending: boolean;
}

/** A filter on the main table (`path` empty) or on a related table named in the selection. */
export interface PathFilter {
  readonly path: readonly string[];
  readonly filter: Filter;
}

export interface ReadPlan {
  readonly schema: string;
  readonly table: string;
  readonly selection: Selection;
  readonly filters: readonly PathFilter[];
  readonly order: readonly Ordering[];
  readonly limit: number;
  readonly offset: number;
}

export interface Statement {
  readonly text: string;
  readonly values: readonly unknown[];
}

export function quoteIdentifier(name: string): string {
  if (name === "" || name.includes("\0")) throw new Error("Invalid database identifier.");
  return `"${name.replaceAll('"', '""')}"`;
}

const COMPARISONS = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  like: "like",
  ilike: "ilike",
} as const;

function arrayLiteral(values: readonly string[]): string {
  return `{${values.map((value) => `"${value.replace(/["\\]/gu, "\\$&")}"`).join(",")}}`;
}

class StatementBuilder {
  readonly values: unknown[] = [];
  private aliases = 0;

  constructor(
    private readonly schema: string,
    private readonly foreignKeys: readonly ForeignKey[],
  ) {}

  /** Values always travel as parameters; PostgreSQL gives each the type of the column it is compared to. */
  private parameter(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }

  alias(): string {
    this.aliases += 1;
    return `t${this.aliases}`;
  }

  tableName(table: string): string {
    return `${quoteIdentifier(this.schema)}.${quoteIdentifier(table)}`;
  }

  filter(filter: Filter, alias: string): string {
    if (filter.kind !== "comparison") return this.group(filter, alias);
    const column = `${alias}.${quoteIdentifier(filter.column)}`;
    const not = filter.negated ? "not " : "";
    if (filter.operator === "is") {
      const word = normalizeIsValue(filter.value as string | null) ?? "null";
      return `${not}${column} is ${word}`;
    }
    if (filter.operator === "in") {
      return `${not}${column} = any(${this.parameter(arrayLiteral(filter.value as string[]))})`;
    }
    const raw = filter.value as string;
    const pattern = filter.operator === "like" || filter.operator === "ilike";
    const value = this.parameter(pattern ? raw.replaceAll("*", "%") : raw);
    return `${not}${column} ${COMPARISONS[filter.operator]} ${value}`;
  }

  private group(group: FilterGroup, alias: string): string {
    const items = group.items.map((item) => this.filter(item, alias));
    return `${group.negated ? "not " : ""}(${items.join(` ${group.kind} `)})`;
  }

  /** How `relation` is joined to `table`: one row (it is referenced) or many (it references us). */
  relationship(table: string, relation: string): { key: ForeignKey; many: boolean } {
    const outgoing = this.foreignKeys.filter(
      (key) => key.fromTable === table && key.toTable === relation,
    );
    const incoming = this.foreignKeys.filter(
      (key) => key.fromTable === relation && key.toTable === table,
    );
    if (outgoing.length + incoming.length !== 1)
      throw new Error(
        `Expected one foreign key between ${table} and ${relation}, found ${outgoing.length + incoming.length}.`,
      );
    const key = outgoing[0] ?? incoming[0]!;
    return { key, many: outgoing.length === 0 && !key.unique };
  }

  private join(table: string, parent: string, relation: string, child: string): string {
    const { key } = this.relationship(table, relation);
    const outgoing = key.fromTable === table;
    const [parentColumns, childColumns] = outgoing
      ? [key.fromColumns, key.toColumns]
      : [key.toColumns, key.fromColumns];
    return parentColumns
      .map(
        (column, index) =>
          `${child}.${quoteIdentifier(childColumns[index]!)} = ${parent}.${quoteIdentifier(column)}`,
      )
      .join(" and ");
  }

  columns(
    table: string,
    alias: string,
    selection: Selection,
    filters: readonly PathFilter[],
  ): string {
    const columns = selection.all ? [`${alias}.*`] : [];
    for (const item of selection.items) {
      if (item.kind === "column") {
        columns.push(`${alias}.${quoteIdentifier(item.column)} as ${quoteIdentifier(item.alias)}`);
        continue;
      }
      const child = this.alias();
      const inner = nested(filters, item.alias);
      const { many } = this.relationship(table, item.relation);
      const only = item.selection.items[0];
      const counts =
        item.selection.items.length === 1 && only?.kind === "column" && only.column === "count";
      const selected = counts
        ? `count(*) as ${quoteIdentifier(only.alias)}`
        : this.columns(item.relation, child, item.selection, inner);
      const where = [
        this.join(table, alias, item.relation, child),
        ...this.conditions(item.relation, child, item.selection, inner),
      ].join(" and ");
      const rows = this.alias();
      const source = `(select ${selected} from ${this.tableName(item.relation)} as ${child} where ${where}) as ${rows}`;
      const value = many
        ? `(select coalesce(json_agg(${rows}), '[]') from ${source})`
        : `(select row_to_json(${rows}) from ${source})`;
      columns.push(`${value} as ${quoteIdentifier(item.alias)}`);
    }
    return columns.join(", ");
  }

  conditions(
    table: string,
    alias: string,
    selection: Selection,
    filters: readonly PathFilter[],
  ): string[] {
    const conditions = filters
      .filter(({ path }) => path.length === 0)
      .map(({ filter }) => this.filter(filter, alias));
    const relations = selection.items.filter((item) => item.kind === "relation");
    for (const { path } of filters) {
      if (path.length > 0 && !relations.some((item) => item.alias === path[0]))
        throw new Error(`Filter names the relation ${path[0]}, which is not selected.`);
    }
    for (const item of relations) {
      if (!item.inner) continue;
      const child = this.alias();
      const where = [
        this.join(table, alias, item.relation, child),
        ...this.conditions(item.relation, child, item.selection, nested(filters, item.alias)),
      ].join(" and ");
      conditions.push(
        `exists (select 1 from ${this.tableName(item.relation)} as ${child} where ${where})`,
      );
    }
    return conditions;
  }
}

function nested(filters: readonly PathFilter[], relation: string): PathFilter[] {
  return filters
    .filter(({ path }) => path[0] === relation)
    .map(({ path, filter }) => ({ path: path.slice(1), filter }));
}

/**
 * Rows come back as one JSON text built by PostgreSQL itself, so numbers, dates and nested rows keep
 * exactly the JSON form every repository schema was written against.
 */
export function buildRead(plan: ReadPlan, foreignKeys: readonly ForeignKey[]): Statement {
  const builder = new StatementBuilder(plan.schema, foreignKeys);
  const alias = builder.alias();
  const columns = builder.columns(plan.table, alias, plan.selection, plan.filters);
  const where = builder.conditions(plan.table, alias, plan.selection, plan.filters);
  const order = plan.order.map(
    ({ column, ascending }) => `${alias}.${quoteIdentifier(column)} ${ascending ? "asc" : "desc"}`,
  );
  const text = [
    `select ${columns} from ${builder.tableName(plan.table)} as ${alias}`,
    ...(where.length > 0 ? [`where ${where.join(" and ")}`] : []),
    ...(order.length > 0 ? [`order by ${order.join(", ")}`] : []),
    `limit ${plan.limit} offset ${plan.offset}`,
  ].join(" ");
  return {
    text: `select coalesce(json_agg(result_rows), '[]')::text as body from (${text}) as result_rows`,
    values: builder.values,
  };
}

/** The number of rows a read matches, ignoring its limit. */
export function buildCount(plan: ReadPlan, foreignKeys: readonly ForeignKey[]): Statement {
  const builder = new StatementBuilder(plan.schema, foreignKeys);
  const alias = builder.alias();
  const where = builder.conditions(plan.table, alias, plan.selection, plan.filters);
  return {
    text: `select count(*)::text as body from ${builder.tableName(plan.table)} as ${alias}${
      where.length > 0 ? ` where ${where.join(" and ")}` : ""
    }`,
    values: builder.values,
  };
}

export interface FunctionSignature {
  readonly arguments: readonly {
    readonly name: string;
    readonly type: string;
    readonly optional: boolean;
  }[];
  readonly returnsSet: boolean;
  /** A table row or named output columns, as opposed to a single value. */
  readonly returnsRow: boolean;
  readonly returnsNothing: boolean;
}

/** The overload that takes every given argument and leaves only optional ones out. */
export function matchSignature(
  signatures: readonly FunctionSignature[],
  given: readonly string[],
): FunctionSignature | null {
  const matches = signatures.filter(
    (signature) =>
      given.every((name) => signature.arguments.some((argument) => argument.name === name)) &&
      signature.arguments.every((argument) => argument.optional || given.includes(argument.name)),
  );
  return matches.length === 1 ? matches[0]! : null;
}

/** Arguments travel as one JSON object; PostgreSQL converts each to the type the function declares. */
export function buildCall(
  schema: string,
  name: string,
  signature: FunctionSignature,
  given: Readonly<Record<string, unknown>>,
  maximumRows: number,
): Statement {
  const used = signature.arguments.filter((argument) => given[argument.name] !== undefined);
  const call = `${quoteIdentifier(schema)}.${quoteIdentifier(name)}(${used
    .map(
      (argument) => `${quoteIdentifier(argument.name)} := input.${quoteIdentifier(argument.name)}`,
    )
    .join(", ")})`;
  const input =
    used.length > 0
      ? `json_to_record($1::json) as input(${used
          .map((argument) => `${quoteIdentifier(argument.name)} ${argument.type}`)
          .join(", ")})`
      : null;
  const limit = signature.returnsSet ? ` limit ${maximumRows}` : "";
  const source = signature.returnsRow
    ? `select output.* from ${input === null ? "" : `${input}, lateral `}${call} as output${limit}`
    : `select ${call} as value${input === null ? "" : ` from ${input}`}${limit}`;
  const item = signature.returnsRow ? "result_rows" : "result_rows.value";
  const body = signature.returnsNothing
    ? "max(result_rows.value::text)"
    : signature.returnsSet
      ? `coalesce(json_agg(${item}), '[]')::text`
      : `coalesce(json_agg(${item}) -> 0, 'null')::text`;
  return {
    // `offset 0` keeps the call in the inner query, so it always runs exactly once.
    text: `select ${body} as body from (${source}${
      signature.returnsSet ? "" : " offset 0"
    }) as result_rows`,
    values: input === null ? [] : [JSON.stringify(given)],
  };
}
