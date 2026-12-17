import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createIsolatedStack, ROOT } from "./isolated-database-suite.mjs";
const exec = promisify(execFile);
const stack = await createIsolatedStack();
try {
  // Rolled back so the concurrency check below starts from an empty installation again.
  const suite = readFileSync(join(ROOT, "database/tests/first_business_onboarding.sql"), "utf8");
  stack.sql(`begin;\n${suite}\nrollback;`);
  // ADR-049 forgotten PIN + owner rescue, also rolled back.
  const pinRecovery = readFileSync(join(ROOT, "database/tests/pin_recovery.sql"), "utf8");
  stack.sql(`begin;\n${pinRecovery}\nrollback;`);
  const input = JSON.stringify({
    businessName: "Concurrent shop",
    ownerName: "Owner",
    username: "owner",
    currency: "EGP",
    timezone: "Africa/Cairo",
    locale: "en",
    countryCode: "EG",
  });
  const verifier = JSON.stringify({ salt: "s", hash: "h", n: 2, r: 1, p: 1, keyLength: 32 });
  // Each psql process is a separate transaction/connection; no shared dev DB or port is used.
  const create = async (key) => {
    const sql = `select settings_private.create_installation('${key}','${input}'::jsonb,'subject-${key}-000000','${verifier}','${verifier}');`;
    try {
      const { stdout } = await exec(
        "docker",
        [
          ...["exec", stack.dbContainer, "psql", "-X", "-v", "ON_ERROR_STOP=1"],
          ...["-U", "commerce_admin", "-d", "commerce", "-At", "-c", sql],
        ],
        { windowsHide: true },
      );
      return stdout.trim();
    } catch (error) {
      if (/Business already created/u.test(String(error.stderr))) return "refused";
      throw error;
    }
  };
  // The POS and a phone submit together (different keys), and one of them also retries.
  const [pos, phone, posRetry] = await Promise.all([create("pos"), create("phone"), create("pos")]);
  if (pos !== posRetry) throw new Error("Concurrent exact replay returned different results");
  if ((pos === "refused") === (phone === "refused")) {
    throw new Error("Exactly one app must create the business");
  }
  stack.sql(
    "do $$ begin if (select count(*) from public.tenants)<>1 or (select count(*) from public.memberships)<>1 then raise exception 'Duplicate business'; end if; end $$;",
  );
  process.stdout.write(
    "One-business lock, own accounts, sessions, recovery, PIN recovery, owner rescue, boundaries and concurrent setup passed.\n",
  );
} finally {
  stack.cleanup();
}
