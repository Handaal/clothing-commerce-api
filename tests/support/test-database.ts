import pg from "pg";

import { createDatabaseClient } from "../../src/database";

/**
 * Database access for tests. Reads and function calls go through the API's own client, with the API's own
 * rights. Tests also need to change rows behind the API's back, which the API itself can never do, so
 * writes live here. Only ever given the address of a disposable database (scripts/isolated-database.mjs).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

interface Result<Data = Row> {
  data: Data | null;
  error: { code: string; message: string } | null;
}

const name = (value: string) => `"${value.replaceAll('"', '""')}"`;

class Statement<Data = Row> implements PromiseLike<Result<Data>> {
  private readonly conditions: string[] = [];
  private returning: string | null = null;
  private one = false;

  constructor(
    private readonly databaseUrl: string,
    private readonly role: string,
    private readonly text: string,
    private readonly values: unknown[] = [],
    /** The text is a `select` already, so every row it finds is the answer. */
    private readonly reads = false,
  ) {}

  eq(column: string, value: unknown): this {
    // `undefined` would silently match nothing, so it is a mistake in the test.
    if (value === undefined) throw new Error(`${column} has no value.`);
    this.values.push(value);
    this.conditions.push(`${name(column)} = $${this.values.length}`);
    return this;
  }

  in(column: string, options: readonly unknown[]): this {
    this.values.push(options);
    this.conditions.push(`${name(column)} = any($${this.values.length})`);
    return this;
  }

  select(columns = "*"): this {
    this.returning =
      columns === "*"
        ? "*"
        : columns
            .split(",")
            .map((column) => name(column.trim()))
            .join(", ");
    return this;
  }

  single(): this {
    this.one = true;
    return this;
  }

  private async run(): Promise<Result<Data>> {
    const client = new pg.Client({ connectionString: this.databaseUrl });
    await client.connect();
    try {
      await client.query(`set role ${name(this.role)}`);
      const where = this.conditions.length > 0 ? ` where ${this.conditions.join(" and ")}` : "";
      const returning = this.returning ? ` returning ${this.returning}` : "";
      const { rows } = await client.query(`${this.text}${where}${returning}`, this.values);
      if (this.one && rows.length !== 1)
        return { data: null, error: { code: "", message: `Expected one row, got ${rows.length}` } };
      const data = this.one ? rows[0] : this.returning || this.reads ? rows : null;
      return { data: data as Data, error: null };
    } catch (error) {
      const { code = "", message } = error as { code?: string; message: string };
      return { data: null, error: { code, message } };
    } finally {
      await client.end();
    }
  }

  then<A = Result<Data>, B = never>(
    onFulfilled?: ((value: Result<Data>) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.run().then(onFulfilled, onRejected);
  }
}

function assignments(row: Readonly<Record<string, unknown>>) {
  const entries = Object.entries(row).filter(([, value]) => value !== undefined);
  return { columns: entries.map(([column]) => name(column)), values: entries.map(([, v]) => v) };
}

export function createTestDatabase(databaseUrl: string) {
  const client = createDatabaseClient({ databaseUrl });
  const role = "service_role";
  return {
    schema: (schema: string) => client.schema(schema),
    rpc: (fn: string, values?: Readonly<Record<string, unknown>>) => client.rpc(fn, values),
    from: (table: string) => ({
      select: client.from(table).select,
      insert: (row: Readonly<Record<string, unknown>>) => {
        const { columns, values } = assignments(row);
        const places = values.map((_, index) => `$${index + 1}`);
        return new Statement(
          databaseUrl,
          role,
          `insert into public.${name(table)} (${columns.join(", ")}) values (${places.join(", ")})`,
          values,
        );
      },
      update: (row: Readonly<Record<string, unknown>>) => {
        const { columns, values } = assignments(row);
        const changes = columns.map((column, index) => `${column} = $${index + 1}`);
        return new Statement(
          databaseUrl,
          role,
          `update public.${name(table)} set ${changes.join(", ")}`,
          values,
        );
      },
      delete: () => new Statement(databaseUrl, role, `delete from public.${name(table)}`),
    }),
  };
}

/** Reads as a visitor without any rights, to prove that nothing is visible. */
export function createAnonymousReader(databaseUrl: string) {
  return {
    from: (table: string) => ({
      select: (columns: string) =>
        new Statement<Row[]>(
          databaseUrl,
          "anon",
          `select ${columns} from public.${name(table)}`,
          [],
          true,
        ),
    }),
  };
}
