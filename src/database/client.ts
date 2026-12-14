import { DatabaseError } from "pg";

import { DatabaseCatalog } from "./catalog";
import type { DatabaseConfiguration } from "./configuration";
import { parseOrExpression, normalizeIsValue, type Operator } from "./filters";
import { sharedPool, type DatabasePool } from "./pool";
import { parseSelection } from "./selection";
import {
  buildCall,
  buildCount,
  buildRead,
  matchSignature,
  type Ordering,
  type PathFilter,
} from "./sql";

/** The most rows one read or call returns; longer lists are read in pages. */
export const MAXIMUM_ROWS = 1000;

/** `code` is PostgreSQL's SQLSTATE, or empty when the database could not be reached. */
export interface DatabaseQueryError {
  readonly code: string;
  readonly message: string;
  readonly details: string;
  readonly hint: string;
}

// Rows are untyped JSON on purpose: every repository validates them with its own schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export interface DatabaseResult<Data = Json> {
  readonly data: Data | null;
  readonly error: DatabaseQueryError | null;
  readonly count: number | null;
}

const NOT_SINGLE: DatabaseQueryError = {
  code: "PGRST116",
  message: "Cannot coerce the result to a single JSON object",
  details: "",
  hint: "",
};

function failure(error: DatabaseQueryError): DatabaseResult {
  return { data: null, error, count: null };
}

function toQueryError(error: unknown): DatabaseQueryError {
  if (error instanceof DatabaseError) {
    return {
      code: error.code ?? "",
      message: error.message,
      details: error.detail ?? "",
      hint: error.hint ?? "",
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: "", message, details: "", hint: "" };
}

/** SQLSTATEs that mean a remembered function or foreign key no longer matches the database. */
const STALE_CATALOG = new Set(["42883", "42P01", "42703", "42725"]);

abstract class DatabaseOperation<Data> implements PromiseLike<DatabaseResult<Data>> {
  constructor(protected readonly context: DatabaseContext) {}

  protected abstract execute(): Promise<DatabaseResult>;

  // Runs when awaited. Database failures are returned as `error`, not thrown.
  then<A = DatabaseResult<Data>, B = never>(
    onFulfilled?: ((value: DatabaseResult<Data>) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.execute()
      .catch((error: unknown) => {
        const queryError = toQueryError(error);
        if (STALE_CATALOG.has(queryError.code)) this.context.catalog.forget();
        return failure(queryError);
      })
      .then(onFulfilled, onRejected);
  }
}

/** One read of a table: built by chaining, run by awaiting. */
export class DatabaseQuery<Data = Json[]> extends DatabaseOperation<Data> {
  private readonly filters: PathFilter[] = [];
  private readonly ordering: Ordering[] = [];
  private maximum = MAXIMUM_ROWS;
  private offset = 0;
  private expects: "many" | "one" | "at-most-one" = "many";

  constructor(
    context: DatabaseContext,
    private readonly schema: string,
    private readonly table: string,
    private readonly columns: string,
    private readonly options: { readonly count?: "exact"; readonly head?: boolean },
  ) {
    super(context);
  }

  eq(column: string, value: unknown): this {
    return this.compare(column, "eq", String(value));
  }

  gt(column: string, value: unknown): this {
    return this.compare(column, "gt", String(value));
  }

  in(column: string, values: readonly unknown[]): this {
    return this.compare(column, "in", values.map(String));
  }

  is(column: string, value: boolean | null): this {
    return this.compare(column, "is", normalizeIsValue(value === null ? null : String(value)));
  }

  not(column: string, operator: "is", value: boolean | null): this {
    return this.compare(
      column,
      operator,
      normalizeIsValue(value === null ? null : String(value)),
      true,
    );
  }

  /** Rows matching any of the comma-separated conditions; see `filters.ts` for the text form. */
  or(expression: string): this {
    this.filters.push({ path: [], filter: parseOrExpression(expression) });
    return this;
  }

  order(column: string, options: { readonly ascending?: boolean } = {}): this {
    this.ordering.push({ column, ascending: options.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    if (!Number.isSafeInteger(count) || count < 0) throw new RangeError("Invalid row limit.");
    this.maximum = Math.min(count, MAXIMUM_ROWS);
    return this;
  }

  /** Rows `from` to `to`, both included, counting from 0. */
  range(from: number, to: number): this {
    if (!Number.isSafeInteger(from) || from < 0) throw new RangeError("Invalid row range.");
    this.offset = from;
    return this.limit(to - from + 1);
  }

  /** Exactly one row, or an error. */
  single(): DatabaseQuery<Json> {
    this.expects = "one";
    return this;
  }

  /** One row, or `null` when nothing matches. */
  maybeSingle(): DatabaseQuery<Json> {
    this.expects = "at-most-one";
    return this;
  }

  private compare(
    path: string,
    operator: Operator,
    value: string | null | readonly string[],
    negated = false,
  ): this {
    const names = path.split(".");
    const column = names.pop()!;
    this.filters.push({
      path: names,
      filter: { kind: "comparison", column, operator, negated, value },
    });
    return this;
  }

  protected async execute(): Promise<DatabaseResult> {
    const selection = parseSelection(this.columns);
    const { pool, catalog } = this.context;
    const foreignKeys = selection.items.some((item) => item.kind === "relation")
      ? await catalog.relations(this.schema)
      : [];
    const plan = {
      schema: this.schema,
      table: this.table,
      selection,
      filters: this.filters,
      order: this.ordering,
      limit: this.maximum,
      offset: this.offset,
    };
    const count =
      this.options.count === "exact"
        ? Number(await pool.run(this.schema, buildCount(plan, foreignKeys)))
        : null;
    if (this.options.head) return { data: null, error: null, count };
    const body = await pool.run(this.schema, buildRead(plan, foreignKeys));
    const rows = JSON.parse(body ?? "[]") as unknown[];
    if (this.expects === "many") return { data: rows, error: null, count };
    if (rows.length === 1) return { data: rows[0], error: null, count };
    if (rows.length === 0 && this.expects === "at-most-one")
      return { data: null, error: null, count };
    return failure({ ...NOT_SINGLE, details: `The result contains ${rows.length} rows` });
  }
}

class DatabaseCall extends DatabaseOperation<Json> {
  constructor(
    context: DatabaseContext,
    private readonly schema: string,
    private readonly name: string,
    private readonly values: Readonly<Record<string, unknown>>,
  ) {
    super(context);
  }

  protected async execute(): Promise<DatabaseResult> {
    const given = Object.keys(this.values).filter((name) => this.values[name] !== undefined);
    const { pool, catalog } = this.context;
    let signature = matchSignature(await catalog.functions(this.schema, this.name), given);
    if (signature === null) {
      catalog.forget();
      signature = matchSignature(await catalog.functions(this.schema, this.name), given);
    }
    if (signature === null) {
      return failure({
        code: "PGRST202",
        message: `Could not find the function ${this.schema}.${this.name}(${given.sort().join(", ")})`,
        details: "",
        hint: "",
      });
    }
    const statement = buildCall(this.schema, this.name, signature, this.values, MAXIMUM_ROWS);
    const body = await pool.run(this.schema, statement);
    // A function that returns nothing has an empty body.
    return { data: body ? JSON.parse(body) : null, error: null, count: null };
  }
}

interface DatabaseContext {
  readonly pool: DatabasePool;
  readonly catalog: DatabaseCatalog;
}

class DatabaseSchema {
  constructor(
    private readonly context: DatabaseContext,
    private readonly name: string,
  ) {}

  from(table: string) {
    return {
      select: (
        columns = "*",
        options: { readonly count?: "exact"; readonly head?: boolean } = {},
      ): DatabaseQuery => new DatabaseQuery(this.context, this.name, table, columns, options),
    };
  }

  rpc(name: string, values: Readonly<Record<string, unknown>> = {}): PromiseLike<DatabaseResult> {
    return new DatabaseCall(this.context, this.name, name, values);
  }
}

/** Reads tables and calls the functions the migrations define. All writes go through functions. */
export class DatabaseClient {
  constructor(private readonly context: DatabaseContext) {}

  schema(name: string): DatabaseSchema {
    return new DatabaseSchema(this.context, name);
  }

  from(table: string) {
    return this.schema("public").from(table);
  }

  rpc(name: string, values?: Readonly<Record<string, unknown>>): PromiseLike<DatabaseResult> {
    return this.schema("public").rpc(name, values);
  }
}

const catalogs = new WeakMap<DatabasePool, DatabaseCatalog>();

/** Opens nothing until the first query. Clients for the same database share their connections. */
export function createDatabaseClient(configuration: DatabaseConfiguration): DatabaseClient {
  const pool = sharedPool(configuration.databaseUrl);
  let catalog = catalogs.get(pool);
  if (catalog === undefined) {
    catalog = new DatabaseCatalog(pool);
    catalogs.set(pool, catalog);
  }
  return new DatabaseClient({ pool, catalog });
}
