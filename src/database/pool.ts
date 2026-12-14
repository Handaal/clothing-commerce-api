import { Pool, type PoolClient } from "pg";

import { quoteIdentifier, type Statement } from "./sql";

/**
 * Every query runs as this role, never as the login. It can only do what the migrations grant it, so a
 * missing permission shows up at once instead of being hidden by a powerful login.
 */
export const DATABASE_ROLE = "service_role";
const MAXIMUM_CONNECTIONS = 10;
const TIMEOUT_MS = 8_000;
const CONNECTION_TIMEOUT_MS = 10_000;

/** Connections are shared by every repository and survive hot reloads in development. */
const shared = globalThis as typeof globalThis & {
  __commerceDatabasePools?: Map<string, DatabasePool>;
};

export class DatabasePool {
  private readonly pool: Pool;
  /** The schema each open connection is currently set to. */
  private readonly schemas = new WeakMap<PoolClient, string>();

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: MAXIMUM_CONNECTIONS,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
      application_name: "clothing-commerce-api",
      // An idle connection never keeps a finished script or test alive.
      allowExitOnIdle: true,
    });
    // A connection lost while idle (for example a database restart) is replaced on the next query.
    this.pool.on("error", (error) => {
      console.error("[database] An idle connection was lost.", error.message);
    });
  }

  /**
   * Runs one statement in its own transaction and returns the text of its `body` column. Unqualified
   * names in SQL resolve in `schema` first, then in `public`.
   */
  async run(schema: string, statement: Statement): Promise<string | null> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    const markBroken = (error: Error) => {
      broken = error;
    };
    client.on("error", markBroken);
    try {
      await this.prepare(client, schema);
      const result = await client.query<{ body: string | null }>(statement.text, [
        ...statement.values,
      ]);
      return result.rows[0]?.body ?? null;
    } finally {
      client.off("error", markBroken);
      client.release(broken);
    }
  }

  private async prepare(client: PoolClient, schema: string): Promise<void> {
    const current = this.schemas.get(client);
    if (current === schema) return;
    const searchPath = `set search_path to ${quoteIdentifier(schema)}, public`;
    await client.query(
      current === undefined
        ? [
            `set role ${quoteIdentifier(DATABASE_ROLE)}`,
            `set statement_timeout to ${TIMEOUT_MS}`,
            `set lock_timeout to ${TIMEOUT_MS}`,
            `set timezone to 'UTC'`,
            searchPath,
          ].join("; ")
        : searchPath,
    );
    this.schemas.set(client, schema);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

export function sharedPool(databaseUrl: string): DatabasePool {
  const pools = (shared.__commerceDatabasePools ??= new Map());
  let pool = pools.get(databaseUrl);
  if (pool === undefined) {
    pool = new DatabasePool(databaseUrl);
    pools.set(databaseUrl, pool);
  }
  return pool;
}

/** Closes every shared connection, for scripts and tests that must finish cleanly. */
export async function closeDatabasePools(): Promise<void> {
  const pools = [...(shared.__commerceDatabasePools?.values() ?? [])];
  shared.__commerceDatabasePools?.clear();
  await Promise.all(pools.map((pool) => pool.close()));
}
