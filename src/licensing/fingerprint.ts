import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";

// The machine code of the computer the API runs on (the shop's main computer). Same method as the Modar cafe
// POS, with Zee's own salt so the two products' codes never match: on Windows the registry MachineGuid
// (survives reinstalling Zee; changes when Windows is reinstalled or the disk moves to new hardware),
// otherwise a hash of hardware traits. Salted and hashed, so the code reveals nothing about the machine, then
// cut to 20 characters and grouped so the owner can read it out.

const SALT = "zee-clothing-commerce::machine-code::v1";

function windowsMachineGuid(): string | null {
  if (process.platform !== "win32") return null;
  try {
    const out = execFileSync(
      "reg",
      ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
      { encoding: "utf8", windowsHide: true },
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([\w-]+)/i);
    return match ? match[1]! : null;
  } catch {
    return null;
  }
}

let cachedIdentity: string | null = null;

function rawIdentity(): string {
  if (cachedIdentity) return cachedIdentity;
  const guid = windowsMachineGuid();
  if (guid) return (cachedIdentity = `guid:${guid}`);
  const cpu = os.cpus()[0]?.model ?? "cpu";
  return (cachedIdentity = `host:${os.hostname()}|cpu:${cpu}|arch:${os.arch()}|mem:${os.totalmem()}`);
}

/** Letters and digits only, upper case: the form a key is compared in. */
export function normalizedMachineCode(identity: string = rawIdentity()): string {
  return createHash("sha256")
    .update(SALT)
    .update(identity)
    .digest("hex")
    .toUpperCase()
    .slice(0, 20);
}

/** What the apps show: XXXXX-XXXXX-XXXXX-XXXXX. */
export function machineCode(identity?: string): string {
  return normalizedMachineCode(identity).replace(/(.{5})(?=.)/g, "$1-");
}

/** Drops dashes, spaces and case, so a key's code compares equal however it was typed. */
export function normalizeMachineCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}
