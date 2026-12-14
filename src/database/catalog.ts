import { z } from "zod";

import type { DatabasePool } from "./pool";
import type { ForeignKey, FunctionSignature } from "./sql";

const SignatureSchema = z.object({
  arguments: z.array(z.object({ name: z.string(), type: z.string(), optional: z.boolean() })),
  returnsSet: z.boolean(),
  returnsRow: z.boolean(),
  returnsNothing: z.boolean(),
});

const ForeignKeySchema = z.object({
  fromTable: z.string(),
  fromColumns: z.array(z.string()),
  toTable: z.string(),
  toColumns: z.array(z.string()),
  unique: z.boolean(),
});

const SIGNATURES = `
select coalesce(json_agg(json_build_object(
  'arguments', (
    select coalesce(json_agg(json_build_object(
      'name', p.proargnames[a.n],
      'type', pg_catalog.format_type(a.type, null),
      'optional', a.n > p.pronargs - p.pronargdefaults
    ) order by a.n), '[]')
    from unnest(p.proargtypes::oid[]) with ordinality as a(type, n)
  ),
  'returnsSet', p.proretset,
  'returnsRow', t.typtype = 'c' or coalesce(p.proargmodes::text[] && '{t,o,b}', false),
  'returnsNothing', p.prorettype = 'pg_catalog.void'::regtype
)), '[]')::text as body
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
join pg_catalog.pg_type t on t.oid = p.prorettype
where n.nspname = $1 and p.proname = $2 and p.prokind = 'f'`;

const FOREIGN_KEYS = `
select coalesce(json_agg(json_build_object(
  'fromTable', source.relname,
  'fromColumns', (
    select json_agg(a.attname order by k.n) from unnest(c.conkey) with ordinality k(attnum, n)
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  ),
  'toTable', target.relname,
  'toColumns', (
    select json_agg(a.attname order by k.n) from unnest(c.confkey) with ordinality k(attnum, n)
    join pg_catalog.pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum
  ),
  'unique', exists (
    select 1 from pg_catalog.pg_constraint u
    where u.conrelid = c.conrelid and u.contype in ('p', 'u')
      and u.conkey @> c.conkey and u.conkey <@ c.conkey
  )
)), '[]')::text as body
from pg_catalog.pg_constraint c
join pg_catalog.pg_class source on source.oid = c.conrelid
join pg_catalog.pg_class target on target.oid = c.confrelid
where c.contype = 'f' and c.conparentid = 0
  and c.connamespace = (select oid from pg_catalog.pg_namespace where nspname = $1)
  and target.relnamespace = source.relnamespace`;

/**
 * What the database says about its own functions and foreign keys. Read once and remembered; a function
 * that is not found, or an error that means the remembered shape is stale, reads it again.
 */
export class DatabaseCatalog {
  private readonly signatures = new Map<string, Promise<FunctionSignature[]>>();
  private readonly foreignKeys = new Map<string, Promise<ForeignKey[]>>();

  constructor(private readonly pool: DatabasePool) {}

  functions(schema: string, name: string): Promise<FunctionSignature[]> {
    return this.remember(this.signatures, `${schema}.${name}`, async () =>
      z
        .array(SignatureSchema)
        .parse(await this.read(schema, { text: SIGNATURES, values: [schema, name] })),
    );
  }

  relations(schema: string): Promise<ForeignKey[]> {
    return this.remember(this.foreignKeys, schema, async () =>
      z
        .array(ForeignKeySchema)
        .parse(await this.read(schema, { text: FOREIGN_KEYS, values: [schema] })),
    );
  }

  forget(): void {
    this.signatures.clear();
    this.foreignKeys.clear();
  }

  private async read(schema: string, statement: { text: string; values: string[] }) {
    return JSON.parse((await this.pool.run(schema, statement)) ?? "[]") as unknown;
  }

  private remember<T>(
    store: Map<string, Promise<T[]>>,
    key: string,
    load: () => Promise<T[]>,
  ): Promise<T[]> {
    const known = store.get(key);
    if (known) return known;
    const loading = load();
    store.set(key, loading);
    // Never remember a failure or an empty answer: a migration may be about to add it.
    loading.then(
      (items) => {
        if (items.length === 0) store.delete(key);
      },
      () => store.delete(key),
    );
    return loading;
  }
}
