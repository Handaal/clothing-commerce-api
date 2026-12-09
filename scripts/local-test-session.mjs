import { createHmac, randomBytes } from "node:crypto";

/**
 * Sessions for the isolated HTTP suites: a fresh random signing key per run and tokens the real API verifies
 * with its ordinary POS token path (ADR-045). There is no test bypass in the server. Fixtures bind their
 * identities to an opaque provider, so run `BIND_FIXTURE_IDENTITIES_SQL` after loading them.
 */
export function createTestSessions() {
  const key = randomBytes(32);
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return {
    signingKey: key.toString("base64"),
    issueToken(subject) {
      const now = Math.floor(Date.now() / 1000);
      const content = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "pos", sub: subject, iat: now, exp: now + 3600 })}`;
      return `${content}.${createHmac("sha256", key).update(content).digest("base64url")}`;
    },
  };
}

export const BIND_FIXTURE_IDENTITIES_SQL =
  "update public.user_identity_provider_bindings set provider='pos_pin' where provider='clerk';";
