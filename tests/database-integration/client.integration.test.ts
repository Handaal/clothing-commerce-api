import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { closeDatabasePools, createDatabaseClient, MAXIMUM_ROWS } from "../../src/database";

const { DATABASE_TEST_URL: databaseUrl, DATABASE_TEST_ADMIN_URL: adminUrl } = process.env;
if (!databaseUrl || !adminUrl)
  throw new Error(
    "Run this suite through pnpm test:database; it requires the disposable database.",
  );

const client = createDatabaseClient({ databaseUrl });
const probe = client.schema("probe");
const admin = new pg.Client({ connectionString: adminUrl });

beforeAll(async () => {
  await admin.connect();
  await admin.query(`
    create schema probe;
    grant usage on schema probe to service_role;
    create table probe.shops (tenant_id int, id int, name text, primary key (tenant_id, id));
    create table probe.items (
      id int primary key, tenant_id int not null, shop_id int, name text, price numeric(12,2),
      big bigint, at timestamptz, day date, flags jsonb, sold boolean,
      foreign key (tenant_id, shop_id) references probe.shops (tenant_id, id));
    create table probe.badges (item_id int primary key references probe.items (id), label text);
    create table probe.hidden (id int);
    create table probe.checks (id int primary key deferrable initially deferred);
    insert into probe.shops values (1, 1, 'One'), (1, 2, 'Two'), (2, 1, 'Other tenant');
    insert into probe.items values
      (1, 1, 1, 'Tee, "red" (S)', 10.50, 9007199254740991, '2026-01-02 03:04:05.123456+02',
       '2026-01-02', '{"b":1,"a":null}', true),
      (2, 1, 1, '100% cotton_x\\y', 0, null, null, null, null, false),
      (3, 1, 2, 'قميص 🙂', 3, 1, '2026-01-02T00:00:00Z', null, '[]', null),
      (4, 1, null, 'loose', 4, 1, '2026-01-03T00:00:00Z', null, null, true);
    insert into probe.badges values (1, 'new');
    insert into probe.checks values (1);
    grant select on probe.shops, probe.items, probe.badges to service_role;
    create function probe.who() returns json language sql as $$ select json_build_object(
      'role', current_user, 'login', session_user, 'zone', current_setting('timezone'),
      'path', current_setting('search_path'), 'limit', current_setting('statement_timeout')) $$;
    create function probe.many(p_count int) returns setof int language sql as
      'select generate_series(1, p_count)';
    create function probe.rows(p_count int) returns table (n int, label text) language sql as
      $$ select g, 'row ' || g from generate_series(1, p_count) g $$;
    create function probe.one_item(p_id int) returns probe.items language sql as
      'select * from probe.items where id = p_id';
    create function probe.nothing() returns void language sql as '';
    create function probe.missing() returns text language sql as 'select null::text';
    create function probe.echo(p_json jsonb, p_list uuid[], p_at timestamptz,
        p_text text default 'left out') returns jsonb language sql as
      $$ select jsonb_build_object('json', p_json, 'list', p_list, 'at', p_at, 'text', p_text) $$;
    create function probe.fail(p_code text) returns void language plpgsql as $$ begin
      raise exception 'refused' using errcode = p_code, detail = 'why', hint = 'try'; end $$;
    create function probe.late_failure() returns int language sql security definer as
      'insert into probe.checks values (1) returning id';
    create function probe.slow() returns void language sql as 'select pg_sleep(30)';
    create function probe.secret() returns int language sql as 'select 1';
    revoke execute on function probe.secret() from public;
    create sequence probe.calls;
    create function probe.call_once() returns bigint language sql security definer as
      $$ select nextval('probe.calls') $$;
  `);
});
afterAll(async () => {
  await closeDatabasePools();
  await admin.end();
});

describe("reading tables", () => {
  it("returns PostgreSQL's own JSON form of every type", async () => {
    const { data, error } = await probe.from("items").select("*").eq("id", 1).single();
    expect(error).toBeNull();
    expect(data).toEqual({
      id: 1,
      tenant_id: 1,
      shop_id: 1,
      name: 'Tee, "red" (S)',
      price: 10.5,
      big: Number.MAX_SAFE_INTEGER,
      at: "2026-01-02T01:04:05.123456+00:00",
      day: "2026-01-02",
      flags: { b: 1, a: null },
      sold: true,
    });
  });

  it("filters", async () => {
    const items = () => probe.from("items").select("id").order("id");
    const ids = async (query: ReturnType<typeof items>) => {
      const { data, error } = await query;
      expect(error).toBeNull();
      return data!.map(({ id }) => id);
    };
    expect(await ids(items().gt("id", 2))).toEqual([3, 4]);
    expect(await ids(items().in("id", [1, 3, 99]))).toEqual([1, 3]);
    expect(await ids(items().in("id", []))).toEqual([]);
    expect(await ids(items().in("name", ['Tee, "red" (S)', "100% cotton_x\\y"]))).toEqual([1, 2]);
    expect(await ids(items().is("shop_id", null))).toEqual([4]);
    expect(await ids(items().not("shop_id", "is", null))).toEqual([1, 2, 3]);
    expect(await ids(items().is("sold", true))).toEqual([1, 4]);
    expect(await ids(items().eq("name", "قميص 🙂"))).toEqual([3]);
    expect(await ids(items().or('name.ilike."*RED*",id.eq.4'))).toEqual([1, 4]);
    const before = "at.lt.2026-01-03T00:00:00Z,and(at.eq.2026-01-03T00:00:00Z,id.lt.4)";
    expect(await ids(items().or(before))).toEqual([1, 3]);
  });

  it("returns related rows: one, many, none and counted", async () => {
    const items = await probe
      .from("items")
      .select("id, shop:shops(name), badges(label)")
      .order("id");
    expect(items.data).toEqual([
      { id: 1, shop: { name: "One" }, badges: { label: "new" } },
      { id: 2, shop: { name: "One" }, badges: null },
      { id: 3, shop: { name: "Two" }, badges: null },
      { id: 4, shop: null, badges: null },
    ]);
    const shops = await probe
      .from("shops")
      .select("name, items(count)")
      .order("tenant_id")
      .order("id");
    expect(shops.data).toEqual([
      { name: "One", items: [{ count: 2 }] },
      { name: "Two", items: [{ count: 1 }] },
      { name: "Other tenant", items: [{ count: 0 }] },
    ]);
    const nested = await probe
      .from("shops")
      .select("items(id, badges(label))")
      .eq("name", "Two")
      .single();
    expect(nested.data).toEqual({ items: [{ id: 3, badges: null }] });
    const required = await probe
      .from("items")
      .select("id, badges!inner(label)", { count: "exact" });
    expect(required).toMatchObject({ data: [{ id: 1 }], count: 1 });
  });

  it("pages and counts", async () => {
    const page = await probe
      .from("items")
      .select("id", { count: "exact" })
      .order("id", { ascending: false })
      .range(1, 2);
    expect(page).toEqual({ data: [{ id: 3 }, { id: 2 }], error: null, count: 4 });
    const head = await probe.from("items").select("id", { count: "exact", head: true }).eq("id", 1);
    expect(head).toEqual({ data: null, error: null, count: 1 });
  });

  it("insists on one row only when asked", async () => {
    const items = () => probe.from("items").select("id");
    const none = await items().eq("id", 99).maybeSingle();
    expect(none).toEqual({ data: null, error: null, count: null });
    expect((await items().eq("id", 99).single()).error?.code).toBe("PGRST116");
    expect((await items().single()).error?.code).toBe("PGRST116");
    expect((await items().maybeSingle()).error?.code).toBe("PGRST116");
  });
});

describe("calling functions", () => {
  it("returns a value, rows, one row, nothing and null", async () => {
    expect((await probe.rpc("many", { p_count: 3 })).data).toEqual([1, 2, 3]);
    expect((await probe.rpc("many", { p_count: 0 })).data).toEqual([]);
    expect((await probe.rpc("rows", { p_count: 1 })).data).toEqual([{ n: 1, label: "row 1" }]);
    expect((await probe.rpc("one_item", { p_id: 4 })).data).toMatchObject({ id: 4, shop_id: null });
    expect(await probe.rpc("nothing")).toEqual({ data: null, error: null, count: null });
    expect(await probe.rpc("missing")).toEqual({ data: null, error: null, count: null });
  });

  it("converts JSON arguments to the declared types, and uses defaults", async () => {
    const id = "0b5c1e0a-1111-4111-8111-111111111111";
    const json = { text: 'O\'Brien \\ "x" 🙂', list: [1, null], nested: { a: "1" } };
    const call = { p_json: json, p_list: [id], p_at: "2026-01-01T02:00:00+02:00" };
    const at = "2026-01-01T00:00:00+00:00";
    const answer = async (extra = {}) => (await probe.rpc("echo", { ...call, ...extra })).data;
    expect(await answer()).toEqual({ json, list: [id], at, text: "left out" });
    expect((await answer({ p_text: undefined })).text).toBe("left out");
    expect((await answer({ p_text: null })).text).toBeNull();
    expect((await answer({ p_list: [] })).list).toEqual([]);
  });

  it("runs a function exactly once per call", async () => {
    const first = (await probe.rpc("call_once")).data as number;
    expect((await probe.rpc("call_once")).data).toBe(first + 1);
  });

  it(`never returns more than ${MAXIMUM_ROWS} rows`, async () => {
    expect((await probe.rpc("many", { p_count: 1500 })).data).toHaveLength(MAXIMUM_ROWS);
    expect((await probe.rpc("rows", { p_count: 1500 })).data).toHaveLength(MAXIMUM_ROWS);
  });

  it("finds a function that was added or changed while running", async () => {
    expect((await probe.rpc("added")).error?.code).toBe("PGRST202");
    await admin.query("create function probe.added() returns int language sql as 'select 1'");
    expect((await probe.rpc("added")).data).toBe(1);
    await admin.query(`drop function probe.added();
      create function probe.added(p_by int) returns int language sql as 'select p_by'`);
    expect((await probe.rpc("added", { p_by: 7 })).data).toBe(7);
  });
});

describe("errors", () => {
  it("passes on PostgreSQL's code, message, detail and hint", async () => {
    const { error } = await probe.rpc("fail", { p_code: "P0001" });
    expect(error).toEqual({ code: "P0001", message: "refused", details: "why", hint: "try" });
    expect((await probe.rpc("fail", { p_code: "40001" })).error?.code).toBe("40001");
  });

  it("reports a rule that is only checked at the end of the transaction", async () => {
    expect(await probe.rpc("late_failure")).toMatchObject({ data: null, error: { code: "23505" } });
  });

  it("reports a missing table, column, relation and a bad value", async () => {
    expect((await probe.from("no_table").select("id")).error?.code).toBe("42P01");
    expect((await probe.from("items").select("no_column")).error?.code).toBe("42703");
    expect((await probe.from("items").select("id, hidden(id)")).error).not.toBeNull();
    expect((await probe.from("items").select("id").eq("id", "x")).error?.code).toBe("22P02");
    const nul = await probe.from("items").select("id").eq("name", "a\u0000b");
    expect(nul.error?.code).toBe("22021");
  });

  it("stops a query that takes longer than 8 seconds, and keeps working", async () => {
    const started = Date.now();
    expect((await probe.rpc("slow")).error?.code).toBe("57014");
    expect(Date.now() - started).toBeLessThan(12_000);
    expect((await probe.rpc("many", { p_count: 1 })).data).toEqual([1]);
  });

  it("reports an unreachable database as an error instead of throwing", async () => {
    const nowhere = createDatabaseClient({ databaseUrl: "postgresql://x:y@127.0.0.1:1/none" });
    const { data, error } = await nowhere.from("items").select("id");
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });
});

describe("rights", () => {
  it("always acts as service_role, in the schema asked for", async () => {
    expect((await probe.rpc("who")).data).toEqual({
      role: "service_role",
      login: "commerce_api",
      zone: "UTC",
      path: "probe, public",
      limit: "8s",
    });
  });

  it("cannot reach what was not granted", async () => {
    expect((await probe.from("hidden").select("id")).error?.code).toBe("42501");
    expect((await probe.rpc("secret")).error?.code).toBe("42501");
  });

  it("gives the login itself no rights", async () => {
    const login = new pg.Client({ connectionString: databaseUrl });
    await login.connect();
    try {
      for (const text of [
        "select * from public.tenants",
        "select probe.who()",
        "set role postgres",
        "set role commerce_admin",
        "set role authenticated",
      ])
        await expect(login.query(text), text).rejects.toMatchObject({ code: "42501" });
    } finally {
      await login.end();
    }
  });

  it("lets no visitor role change a table", async () => {
    const { rows } = await admin.query(`
      select r.name, t.tablename, p.privilege from pg_tables t
      cross join (values ('anon'), ('authenticated'), ('commerce_api')) r(name)
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(privilege)
      where t.schemaname = 'public'
        and has_table_privilege(r.name, format('public.%I', t.tablename), p.privilege)`);
    expect(rows).toEqual([]);
  });
});

describe("connections", () => {
  it("answers many requests at once over at most ten connections, each in its own schema", async () => {
    const answers = await Promise.all(
      Array.from({ length: 200 }, async (_, n) => {
        if (n % 2 === 0) return (await probe.rpc("who")).data.path === "probe, public";
        return (await client.from("tenants").select("id")).error === null;
      }),
    );
    expect(answers.every(Boolean)).toBe(true);
    const { rows } = await admin.query(
      "select count(*)::int as n from pg_stat_activity where application_name = 'clothing-commerce-api'",
    );
    expect(rows[0].n).toBeGreaterThan(1);
    expect(rows[0].n).toBeLessThanOrEqual(10);
  });

  it("recovers by itself after the database drops every connection", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await admin.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'clothing-commerce-api'",
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const answers = await Promise.all(Array.from({ length: 20 }, () => probe.rpc("who")));
    expect(answers.every(({ error }) => error === null)).toBe(true);
  });
});
