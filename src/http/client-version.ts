// Too-old tills (ADR-048). Each POS release carries an SDK version and sends it in `X-Client-Version`. When a
// server change would break older tills, raise the minimum here (or with COMMERCE_MIN_POS_SDK on the server):
// an older till then gets 426 CLIENT_UPGRADE_REQUIRED, shows "please update" and installs the waiting update,
// instead of failing in confusing ways. Changes that only add things never need this.

/** The oldest POS (by its SDK version) this server still works with. */
export const MINIMUM_POS_SDK_VERSION = "0.82.0";

type Environment = Readonly<Record<string, string | undefined>>;

function parts(version: string): number[] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Negative when a < b. Unreadable versions compare as equal (never lock a till out by mistake). */
export function compareVersions(a: string, b: string): number {
  const left = parts(a);
  const right = parts(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i]! - right[i]!;
  return 0;
}

export function minimumPosVersion(environment: Environment = process.env): string {
  const configured = environment.COMMERCE_MIN_POS_SDK?.trim();
  return configured && parts(configured) ? configured : MINIMUM_POS_SDK_VERSION;
}

/** The refusal for a till older than the minimum; null for everything else (phones, the website, health). */
export function clientUpgradeRequired(
  headers: Pick<Headers, "get">,
  pathname: string,
  environment: Environment = process.env,
): { code: "CLIENT_UPGRADE_REQUIRED"; message: string; minimum: string } | null {
  if (headers.get("x-client-type") !== "pos-desktop") return null;
  if (pathname.replace(/\/+$/, "") === "/api/v1/health") return null;
  const version = headers.get("x-client-version");
  const minimum = minimumPosVersion(environment);
  if (!version || compareVersions(version, minimum) >= 0) return null;
  return {
    code: "CLIENT_UPGRADE_REQUIRED",
    message: "This POS is too old for the server. Restart it to install the update.",
    minimum,
  };
}
