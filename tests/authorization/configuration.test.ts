import { describe, expect, it } from "vitest";

import { readOfflineCachedVouchersEnabled } from "../../src/config/auth-environment";
import { readDatabaseConfiguration } from "../../src/database";

describe("server-only database configuration", () => {
  it("reads the server's database address", () => {
    const databaseUrl = "postgresql://commerce_api:secret@127.0.0.1:5433/commerce";
    expect(readDatabaseConfiguration({ DATABASE_URL: databaseUrl })).toEqual({ databaseUrl });
  });

  it("fails closed when the address is absent or is not a PostgreSQL address", () => {
    for (const DATABASE_URL of [undefined, "", "not-a-url", "https://example.test"])
      expect(() => readDatabaseConfiguration({ DATABASE_URL })).toThrow();
  });

  it("does not accept public-prefixed values as server credential substitutes", () => {
    expect(() =>
      readDatabaseConfiguration({ NEXT_PUBLIC_DATABASE_URL: "postgresql://localhost/commerce" }),
    ).toThrow();
  });
});

describe("POS_OFFLINE_CACHED_VOUCHERS (ADR-042 §13.6)", () => {
  it("is off unless exactly 'enabled'", () => {
    expect(readOfflineCachedVouchersEnabled({})).toBe(false);
    for (const value of ["", "true", "1", "on", "ENABLED", "yes"])
      expect(readOfflineCachedVouchersEnabled({ POS_OFFLINE_CACHED_VOUCHERS: value })).toBe(false);
    expect(readOfflineCachedVouchersEnabled({ POS_OFFLINE_CACHED_VOUCHERS: " enabled " })).toBe(
      true,
    );
  });
});
