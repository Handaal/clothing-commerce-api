import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createIsolatedStack, EXCLUDE_DB_ONLY, ROOT } from "./isolated-supabase-suite.mjs";
const stack = await createIsolatedStack({ excluded: EXCLUDE_DB_ONLY });
try {
  stack.sql(readFileSync(join(ROOT, "supabase/tests/guided_shop_setup.sql"), "utf8"));
  console.log(
    "Guided shop setup: readiness, scope coupling, exact replay, stale revision, cross-tenant rejection and preserved stock passed.",
  );
} finally {
  stack.cleanup();
}
