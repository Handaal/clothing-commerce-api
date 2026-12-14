import { z } from "zod";

const DatabaseUrlSchema = z.url().refine((value) => {
  const { protocol } = new URL(value);
  return protocol === "postgres:" || protocol === "postgresql:";
}, "Expected a postgresql:// connection string");

const DatabaseEnvironmentSchema = z.object({ DATABASE_URL: DatabaseUrlSchema });

/** How the API reaches its PostgreSQL database. Server-only: the URL holds the password. */
export interface DatabaseConfiguration {
  readonly databaseUrl: string;
}

export function readDatabaseConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): DatabaseConfiguration {
  return { databaseUrl: DatabaseEnvironmentSchema.parse(environment).DATABASE_URL };
}
