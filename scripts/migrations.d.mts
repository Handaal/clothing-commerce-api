export declare const ROOT: string;
export declare const MIGRATIONS_DIRECTORY: string;

export declare function readMigrations(
  directory?: string,
): { version: string; name: string; sql: string; checksum: string }[];

export declare function migrate(
  ownerUrl: string,
  options?: { directory?: string; log?: (line: string) => void },
): Promise<{ applied: string[]; total: number }>;
