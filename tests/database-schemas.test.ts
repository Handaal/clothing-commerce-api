import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The database schemas the API reads or calls. Using a schema does not grant access to it: what the API
// may do is decided by the grants to service_role in the migrations. This list makes a new one a
// deliberate, reviewed change.
const intendedSchemas = [
  "attendance_private",
  "cash_drawer_private",
  "catalog_private",
  "catalog_public",
  "customers_ar_private",
  "fulfillments_private",
  "inventory_private",
  "offline_pos_private",
  "online_private",
  "orders_private",
  "pos_sales_private",
  "promotions_private",
  "public",
  "reporting_private",
  "returns_private",
  "settings_private",
  "staff_private",
  "suppliers_private",
];

describe("database schemas", () => {
  it("are exactly the ones intentionally used by API repositories", async () => {
    const used = new Set<string>();
    for (const entry of await readdir("src", { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
      const source = await readFile(path.join(entry.parentPath, entry.name), "utf8");
      for (const [, argument] of source.matchAll(/\.schema\(\s*([\w"]+)\s*,?\s*\)/gu)) {
        const literal = /^"(\w+)"$/u.exec(argument)?.[1];
        const constant = new RegExp(`const ${argument} = "(\\w+)"`, "u").exec(source)?.[1];
        if (literal ?? constant) used.add((literal ?? constant)!);
      }
      // Shop operations passes the schema name to one shared helper.
      for (const [, schema] of source.matchAll(/this\.call\(\w+, "(\w+)"/gu)) used.add(schema);
    }
    expect([...used].sort()).toEqual(intendedSchemas);
  });
});
