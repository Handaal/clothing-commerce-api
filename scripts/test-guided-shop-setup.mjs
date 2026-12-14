import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createIsolatedStack, ROOT } from "./isolated-database-suite.mjs";
const stack = await createIsolatedStack();
try {
  stack.sql(readFileSync(join(ROOT, "database/tests/guided_shop_setup.sql"), "utf8"));
  console.log(
    "Guided shop setup: readiness, scope coupling, exact replay, stale revision, cross-tenant rejection and preserved stock passed.",
  );
} finally {
  stack.cleanup();
}
