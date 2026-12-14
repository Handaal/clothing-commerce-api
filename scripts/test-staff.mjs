// The REAL Admin-Mobile staff UI (acceptance/staff.runtime.tsx, scenarios A to N) against the REAL API and a
// disposable database. The fixture graph is a tenant-wide staff.manage administrator, linkable identities,
// a shared-email duplicate pair, subset / escalated / archived / permissionless / foreign roles and scopes,
// and a second admin-eligible identity for the two-admin last-admin proof.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  bootIsolatedApiServer,
  createIsolatedStack,
  freePort,
  ROOT,
} from "./isolated-database-suite.mjs";
import { sanitizedChildEnv } from "./isolation-guard.mjs";
import { BIND_FIXTURE_IDENTITIES_SQL, createTestSessions } from "./local-test-session.mjs";
import { handleInterrupts } from "./returns-test-resources.mjs";

// The Admin-Mobile app under test is a sibling checkout; override with ADMIN_MOBILE_DIR if elsewhere.
const adminMobile =
  process.env.ADMIN_MOBILE_DIR ?? join(dirname(ROOT), "clothing-commerce-admin-mobile");
if (!existsSync(join(adminMobile, "acceptance/staff.runtime.tsx")))
  throw new Error(
    `Admin-Mobile checkout not found at ${adminMobile}; set ADMIN_MOBILE_DIR to its path.`,
  );
if (!existsSync(join(adminMobile, "node_modules/vitest/vitest.mjs")))
  throw new Error(
    `Admin-Mobile dependencies are not installed; run pnpm install in ${adminMobile}.`,
  );

const stack = await createIsolatedStack();
let stopServer = () => {};
function cleanup() {
  // The database is removed even if stopping the server fails.
  try {
    stopServer();
  } finally {
    stack.cleanup();
  }
}
const removeInterruptHandlers = handleInterrupts(cleanup);
try {
  // Database RLS proof for the staff surface plus the shared tenant boundary it depends on.
  stack.database.pgTap(["phase_2o_staff_rls.test.sql", "phase_1c_b_tenant_rls.test.sql"]);
  stack.applyFixtures(["phase_2h_pos_sale.setup.sql", "phase_2o_staff.setup.sql"]);
  stack.sql(BIND_FIXTURE_IDENTITIES_SQL);
  const { issueToken, signingKey } = createTestSessions();
  const server = await bootIsolatedApiServer({
    stack,
    nextPort: await freePort(),
    env: { DATABASE_URL: stack.database.databaseUrl, POS_AUTH_SIGNING_KEY: signingKey },
  });
  stopServer = server.killer;
  const { baseUrl } = server;
  process.stdout.write(
    "Real Next.js API and disposable database ready; using locally signed test session.\n",
  );
  const env = sanitizedChildEnv({
    STAFF_TEST_URL: baseUrl,
    STAFF_TEST_CONTAINER: stack.dbContainer,
    STAFF_TEST_TENANT_ID: "2a000001-0000-4000-8000-000000000001",
    STAFF_TEST_TOKEN: issueToken("pos-full"),
    // A second, independent admin-eligible session (identity 2a…10-05, binding subject "staff-admin-2").
    // It has NO membership until scenario J provisions its tenant-wide admin membership at runtime; once
    // provisioned this session can authoritatively re-read staff state to prove the two-admin removal
    // succeeded and it remains the effective administrator, WITHOUT relying on the (now powerless) base
    // actor session that just removed its own last-admin authority.
    STAFF_TEST_SECOND_ADMIN_TOKEN: issueToken("staff-admin-2"),
    STAFF_TEST_ELIGIBLE_EMAIL: "dana@example.test",
    STAFF_TEST_DUP_EMAIL: "shared@example.test",
    STAFF_TEST_PARTIAL_EMAIL: "percy@example.test",
    EXPO_PUBLIC_COMMERCE_API_URL: baseUrl,
  });
  stack.run(
    process.execPath,
    [
      join(adminMobile, "node_modules/vitest/vitest.mjs"),
      "run",
      "--config",
      "vitest.runtime.config.mts",
      "acceptance/staff.runtime.tsx",
    ],
    { cwd: adminMobile, env, stdio: "inherit" },
  );
  process.stdout.write("Staff database RLS and real Admin-Mobile UI runtime acceptance passed.\n");
} finally {
  removeInterruptHandlers();
  cleanup();
}
