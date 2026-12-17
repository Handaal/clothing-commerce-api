// Make an owner rescue key (ADR-049): the last way back in for a shop owner who has lost the Admin Mobile
// password, the till PIN AND the recovery code, when there is no second owner to help.
//
//   node tools/owner-rescue-gen.mjs <REQUEST-CODE> <username> [--hours N]
//
// On the till: Forgot PIN? → "I'm the owner and lost my recovery code" shows the request code for the username.
// BEFORE running this, make sure the person calling really is the shop's owner (call them back on the number
// you have on file, or meet them): this key hands over the whole shop. The key works only for that username,
// that shop and that request, only once, and for at most 48 hours (default 24). Every key made is logged in
// tools/keys/rescues-issued.jsonl. Uses the licence private key (tools/keys/license-private.pem).

import { createPrivateKey, sign } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const privPath = join(root, "tools", "keys", "license-private.pem");
const ledgerPath = join(root, "tools", "keys", "rescues-issued.jsonl");

if (!existsSync(privPath)) {
  console.error(`\nNo private key at ${privPath}\nCopy the licence private key there first.\n`);
  process.exit(1);
}

const [, , rawCode, rawUser, ...rest] = process.argv;
if (!rawCode || !rawUser) {
  console.error("\nUsage: node tools/owner-rescue-gen.mjs <REQUEST-CODE> <username> [--hours N]\n");
  process.exit(1);
}

let hours = 24;
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === "--hours") {
    hours = Number(rest[++i]);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 48) {
      console.error("\n--hours needs a number from 1 to 48\n");
      process.exit(1);
    }
  } else {
    console.error(`\nUnknown argument: ${rest[i]}\n`);
    process.exit(1);
  }
}

const req = rawCode.toUpperCase().replace(/[^A-Z2-7]/g, "");
if (req.length !== 20) {
  console.error(
    `\nA request code has 20 letters and digits (A-Z, 2-7); this one has ${req.length}.\n`,
  );
  process.exit(1);
}
const user = rawUser.trim().toLowerCase();
const now = Date.now();
const payload = {
  typ: "zee-owner-rescue",
  product: "zee",
  req,
  user,
  iat: new Date(now).toISOString(),
  exp: new Date(now + hours * 3_600_000).toISOString(),
};
const body = Buffer.from(JSON.stringify(payload), "utf8");
const key =
  body.toString("base64url") +
  "." +
  sign(null, body, createPrivateKey(readFileSync(privPath))).toString("base64url");

appendFileSync(
  ledgerPath,
  JSON.stringify({ issuedAt: payload.iat, username: user, requestCode: req, exp: payload.exp }) +
    "\n",
  "utf8",
);
console.log("\nOwner rescue key for", user, "· request", req.replace(/(.{5})(?=.)/g, "$1-"));
console.log("Works until:", payload.exp, "(once)");
console.log("\n" + key + "\n");
console.log("Logged in", ledgerPath, "\n");
