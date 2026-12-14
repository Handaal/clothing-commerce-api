// Type declarations for the isolated-suite harness so its database-free helpers can be unit tested from
// TypeScript. The runtime implementation lives in isolated-database-suite.mjs.

export declare const ROOT: string;

export declare function freePort(): Promise<number>;

export declare function verifyPgtapPlan(file: string, expected?: number): void;

export interface IsolatedDatabase {
  readonly container: string;
  readonly databaseUrl: string;
  readonly ownerUrl: string;
  readonly adminUrl: string;
  readonly anonUrl: string;
  sql(source: string): { stdout: string };
  pgTap(files: readonly string[]): void;
}

export interface IsolatedSuiteSpec {
  name: string;
  setupSql?: string[];
  extraSql?: string;
  rls?: { files: string[]; plans?: Array<{ file: string; expected?: number }> };
  vitest?: {
    dir: string;
    env: (database: IsolatedDatabase) => Record<string, string | undefined>;
  };
}

export declare function runIsolatedDatabaseSuite(spec: IsolatedSuiteSpec): Promise<void>;
