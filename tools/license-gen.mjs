// Make an activation key for one shop computer.
//
//   node tools/license-gen.mjs <MACHINE-CODE> "<shop name>" [--exp YYYY-MM-DD | --days N]
//
// The owner reads the machine code off the POS activation screen (Settings → Licence once activated) and
// sends it to you. Run this and send back the printed key; they paste it into the POS. The key works only on
// that computer. No --exp / --days: no end date. After the end date the shop stays open read-only until a
// renewal key is entered (made the same way). Every key issued is logged in tools/keys/licenses-issued.jsonl.

import { createPrivateKey, sign } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const privPath = join(root, "tools", "keys", "license-private.pem");
const ledgerPath = join(root, "tools", "keys", "licenses-issued.jsonl");

if (!existsSync(privPath)) {
  console.error(
    `\nNo private key at ${privPath}\nCopy yours there (or, first time only: node tools/license-keygen.mjs).\n`,
  );
  process.exit(1);
}

const [, , rawCode, ...rest] = process.argv;
if (!rawCode) {
  console.error(
    '\nUsage: node tools/license-gen.mjs <MACHINE-CODE> "<shop name>" [--exp YYYY-MM-DD | --days N]\n',
  );
  process.exit(1);
}

let exp;
const nameParts = [];
for (let i = 0; i < rest.length; i++) {
  const arg = rest[i];
  if (arg === "--exp") {
    const value = rest[++i];
    if (!value || Number.isNaN(Date.parse(value))) {
      console.error(`\nNot a date: ${value}\n`);
      process.exit(1);
    }
    // The end of that day (local time), so "--exp 2027-12-31" still works all of the 31st.
    exp = new Date(`${value}T23:59:59`).toISOString();
  } else if (arg === "--days") {
    const days = Number(rest[++i]);
    if (!Number.isFinite(days) || days <= 0) {
      console.error("\n--days needs a positive number\n");
      process.exit(1);
    }
    exp = new Date(Date.now() + days * 86_400_000).toISOString();
  } else {
    nameParts.push(arg);
  }
}

const fp = rawCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
if (fp.length !== 20) {
  console.error(`\nA machine code has 20 letters and digits; this one has ${fp.length}.\n`);
  process.exit(1);
}
const name = nameParts.join(" ").trim();
const payload = {
  typ: "zee-license",
  product: "zee",
  fp,
  iat: new Date().toISOString(),
  ...(name ? { name } : {}),
  ...(exp ? { exp } : {}),
};
const payloadBuf = Buffer.from(JSON.stringify(payload), "utf8");
const key =
  payloadBuf.toString("base64url") +
  "." +
  sign(null, payloadBuf, createPrivateKey(readFileSync(privPath))).toString("base64url");

appendFileSync(
  ledgerPath,
  JSON.stringify({
    issuedAt: payload.iat,
    shop: name || null,
    machineCode: fp,
    exp: exp ?? null,
    key,
  }) + "\n",
  "utf8",
);
console.log("\nActivation key for machine code", fp.replace(/(.{5})(?=.)/g, "$1-"));
if (name) console.log("Licensed to:", name);
console.log("Ends:", exp ?? "never");
console.log("\n" + key + "\n");
console.log("Logged in", ledgerPath, "\n");
