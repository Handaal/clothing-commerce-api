import { describe, expect, it } from "vitest";

import {
  readOfflineCachedVouchersEnabled,
  readSupabasePrivilegedConfiguration,
} from "../../src/config/auth-environment";

describe("server-only authentication configuration", () => {
  it("fails closed when privileged Supabase values are absent", () => {
    expect(() => readSupabasePrivilegedConfiguration({ SUPABASE_URL: "not-a-url" })).toThrow();
  });

  it("does not accept public-prefixed values as server credential substitutes", () => {
    expect(() =>
      readSupabasePrivilegedConfiguration({
        SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: "must-not-be-used",
      }),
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
