import { describe, expect, it } from "vitest";

import { parseOrExpression } from "../../src/database/filters";
import { parseSelection } from "../../src/database/selection";
import {
  buildCall,
  buildCount,
  buildRead,
  matchSignature,
  quoteIdentifier,
  type ForeignKey,
  type FunctionSignature,
  type ReadPlan,
} from "../../src/database/sql";

const plan = ({ columns = "id", ...changes }: Partial<ReadPlan> & { columns?: string } = {}) => ({
  schema: "public",
  table: "orders",
  selection: parseSelection(columns),
  filters: [],
  order: [],
  limit: 10,
  offset: 0,
  ...changes,
});
const key = (changes: Partial<ForeignKey> = {}): ForeignKey => ({
  fromTable: "lines",
  fromColumns: ["tenant_id", "order_id"],
  toTable: "orders",
  toColumns: ["tenant_id", "id"],
  unique: false,
  ...changes,
});
const where = (text: string, path: string[] = []) => ({
  path,
  filter: parseOrExpression(text).items[0]!,
});

describe("filter text", () => {
  it("reads a paging condition with nested groups", () => {
    const at = { kind: "comparison", column: "at", negated: false, value: "2026-01-01" };
    expect(parseOrExpression("at.lt.2026-01-01,and(at.eq.2026-01-01,id.lt.5)")).toEqual({
      kind: "or",
      negated: false,
      items: [
        { ...at, operator: "lt" },
        {
          kind: "and",
          negated: false,
          items: [
            { ...at, operator: "eq" },
            { kind: "comparison", column: "id", operator: "lt", negated: false, value: "5" },
          ],
        },
      ],
    });
  });

  it("keeps quoted commas, brackets, quotes and dots inside the value", () => {
    const [item] = parseOrExpression('name.ilike."a, (b) \\"c\\" \\\\ d.e"').items;
    expect(item).toMatchObject({ column: "name", value: 'a, (b) "c" \\ d.e' });
    expect(parseOrExpression("at.gt.2026-01-01T10:00:00.5+02:00").items[0]).toMatchObject({
      value: "2026-01-01T10:00:00.5+02:00",
    });
  });

  it("reads lists, nulls and negations", () => {
    const { items } = parseOrExpression('a.in.(x,"y,z"),b.in.(),c.is.null,d.not.is.null');
    expect(items).toMatchObject([
      { value: ["x", "y,z"] },
      { value: [] },
      { value: null, negated: false },
      { value: null, negated: true },
    ]);
    expect(parseOrExpression("not.and(a.eq.1,b.eq.2)").items[0]).toMatchObject({
      kind: "and",
      negated: true,
    });
  });

  it.each([
    "",
    "a",
    "a.eq",
    "a.frob.1",
    "a;drop table x.eq.1",
    "a b.eq.1",
    "and(a.eq.1",
    "a.eq.1)",
    'a.eq."x',
    "a.is.5",
    "a.in.1",
  ])("refuses %j", (text) => {
    expect(() => parseOrExpression(text)).toThrow();
  });
});

describe("column lists", () => {
  it("reads columns, new names, related tables and counts", () => {
    const { all, items } = parseSelection(
      "*, a, b:c, lines!inner(id, product:products(name)), tags(count)",
    );
    expect(all).toBe(true);
    expect(items).toMatchObject([
      { kind: "column", column: "a", alias: "a" },
      { kind: "column", column: "c", alias: "b" },
      {
        kind: "relation",
        alias: "lines",
        relation: "lines",
        inner: true,
        selection: {
          items: [
            { column: "id" },
            { alias: "product", relation: "products", selection: { items: [{ column: "name" }] } },
          ],
        },
      },
      { relation: "tags", inner: false, selection: { items: [{ column: "count" }] } },
    ]);
  });

  it.each(["", "a;b", "a,,b", "lines(id", "a:b:c", 'x"y', "a-b"])("refuses %j", (text) => {
    expect(() => parseSelection(text)).toThrow();
  });
});

describe("SQL text", () => {
  it("quotes every name and sends every value as a parameter", () => {
    expect(quoteIdentifier('a"b')).toBe('"a""b"');
    expect(() => quoteIdentifier("")).toThrow();
    const hostile = "x'; drop table orders; --";
    const filters = [where(`name.eq."${hostile}"`), where(`note.in.("${hostile}")`)];
    const { text, values } = buildRead(plan({ filters }), []);
    expect(text).not.toContain("drop table");
    expect(values).toEqual([hostile, `{"${hostile}"}`]);
  });

  it("uses * as the wildcard of a text search, and orders, limits and skips", () => {
    const order = [
      { column: "at", ascending: false },
      { column: "id", ascending: true },
    ];
    const filters = [where("name.ilike.*tee*")];
    const { text, values } = buildRead(plan({ filters, order, limit: 5, offset: 20 }), []);
    expect(values).toEqual(["%tee%"]);
    expect(text).toContain('order by t1."at" desc, t1."id" asc limit 5 offset 20');
  });

  it("joins related rows by every column of the foreign key", () => {
    const many = buildRead(plan({ columns: "id, lines(id)" }), [key()]).text;
    expect(many).toContain('t2."tenant_id" = t1."tenant_id" and t2."order_id" = t1."id"');
    expect(many).toContain("json_agg(t3)");
    // A unique key, or a key on our own side, gives one object instead of a list.
    const one = buildRead(plan({ columns: "id, lines(id)" }), [key({ unique: true })]).text;
    expect(one).toContain("row_to_json(t3)");
    const parent = buildRead(plan({ table: "lines", columns: "id, orders(id)" }), [key()]).text;
    expect(parent).toContain("row_to_json(t3)");
  });

  it("only lets a required related row remove the main row, also when counting", () => {
    const filters = [where("sku.eq.A", ["lines"])];
    const loose = plan({ columns: "id, lines(id)", filters });
    const strict = plan({ columns: "id, lines!inner(id)", filters });
    expect(buildCount(loose, [key()]).text).not.toContain("exists");
    expect(buildCount(strict, [key()])).toMatchObject({
      text: expect.stringContaining("exists"),
      values: ["A"],
    });
    expect(buildRead(strict, [key()]).values).toEqual(["A", "A"]);
  });

  it("refuses a relation that is missing, ambiguous or not selected", () => {
    const related = plan({ columns: "id, lines(id)" });
    expect(() => buildRead(related, [])).toThrow(/found 0/);
    const two = [key(), key({ toColumns: ["tenant_id", "other"] })];
    expect(() => buildRead(related, two)).toThrow(/found 2/);
    const filters = [where("a.eq.1", ["lines"])];
    expect(() => buildRead(plan({ filters }), [])).toThrow(/not selected/);
  });
});

describe("function calls", () => {
  const signature = (
    names: readonly (readonly [name: string, type: string, optional?: boolean])[],
    changes: Partial<FunctionSignature> = {},
  ): FunctionSignature => ({
    arguments: names.map(([name, type, optional = false]) => ({ name, type, optional })),
    returnsSet: false,
    returnsRow: false,
    returnsNothing: false,
    ...changes,
  });

  it("picks the overload that fits the given arguments", () => {
    const short = signature([["p_a", "uuid"]]);
    const long = signature([
      ["p_a", "uuid"],
      ["p_b", "text"],
      ["p_c", "integer", true],
    ]);
    expect(matchSignature([short, long], ["p_a"])).toBe(short);
    expect(matchSignature([short, long], ["p_b", "p_a"])).toBe(long);
    expect(matchSignature([short, long], ["p_a", "p_c"])).toBeNull();
    expect(matchSignature([short, long], ["p_a", "p_typo"])).toBeNull();
    expect(matchSignature([short, short], ["p_a"])).toBeNull();
  });

  it("sends the arguments as one JSON value and leaves out undefined ones", () => {
    const save = signature([
      ["p_a", "uuid"],
      ["p_b", "text", true],
    ]);
    const { text, values } = buildCall(
      "staff_private",
      "save",
      save,
      { p_a: "x", p_b: undefined },
      9,
    );
    expect(text).toContain('"staff_private"."save"("p_a" := input."p_a")');
    expect(values).toEqual(['{"p_a":"x"}']);
  });

  it("calls a function without arguments, and limits a function that returns rows", () => {
    expect(buildCall("public", "now_is", signature([]), {}, 1000).values).toEqual([]);
    const rows = signature([], { returnsSet: true, returnsRow: true });
    expect(buildCall("public", "list", rows, {}, 1000).text).toContain("limit 1000");
  });
});
