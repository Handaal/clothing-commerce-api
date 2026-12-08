# Product archive and reactivation

Current behavior as of 2026-12-02; migration
`supabase/migrations/20261202120000_product_reactivation.sql`. This supersedes the Phase 2A rule
that normal product archive was terminal. It uses the existing lifecycle API and SDK method.

## Behavior and purpose

Archiving removes a product from selling/publication without deleting the identity or commercial
history. Reactivation allows a discontinued item to return without creating duplicate variants,
SKUs, stock records, or order references.

| Action                                 | Internal product state                                | Website state                                         |
| -------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| Archive active/draft product           | `archived`; timestamp/reason recorded                 | Atomically unpublished; publication timestamp cleared |
| Reactivate archived product            | `active` or `draft`; archive timestamp/reason cleared | Remains unpublished                                   |
| Publish reactivated active product     | `active`                                              | Explicit publish after existing publication checks    |
| Move published active product to draft | Rejected until explicitly unpublished                 | No implicit deactivation                              |

Product archive does not rewrite stock quantities, movement history, orders, or variant identities.
Publication remains independent from internal lifecycle. Reintroducing a product is not evidence
that it has an eligible active variant, price, or stock.

## Contract, authorization, and persistence

- `POST /api/v1/products/{productId}/status` and
  `client.withTenant(tenantId).setProductStatus({ productId, status, archiveReason?, idempotencyKey })`.
- Lifecycle writes require `catalog.author` on the product's authorized brand resource.
  Publishing/unpublishing remains a separate `catalog.publish` command.
- `catalog_private.set_product_status` retains its existing owner/grants, row lock, replay ledger,
  normalized intent fingerprint, and tenant/product lookup. The migration replaces the function
  in place and removes only the terminal-archive guard.
- Identical retries return the recorded result; a reused key with different intent conflicts.
  Older replay history and the existing lifecycle error mapping remain valid.

The POS Inventory desk can archive/reactivate a whole product. Archived rows are marked and sorted
after live rows; live item/SKU/stock/value totals exclude them. A catalog-change event refreshes the
till catalog. Client stock/status presentation is not the sellability authority.

## Files and verification

- Migration: `supabase/migrations/20261202120000_product_reactivation.sql`.
- Catalog application boundary: `src/catalog/catalog-management-service.ts`.
- Persistence acceptance: `supabase/tests/phase_2j_catalog_management.sql`.
- POS UI/tests: `src/renderer/inventory/InventoryDesk.tsx` and
  `InventoryDesk.archive.test.tsx` in the POS repository.

From the API repo:

```powershell
pnpm test:catalog:management
```

This passed on December 2 using a disposable PostgreSQL container with every migration. Assertions
cover force-unpublication, reactivation leaving the product unpublished, cleared archive metadata,
and lifecycle replay. POS unit tests also passed; native/packaged end-to-end acceptance was not rerun.

## Safe maintenance and troubleshooting

Keep migrations append-only and test on owned disposable resources. If a local API still rejects
archive restoration, check that the December 2 migration is applied to that API's database.
A restored product staying off the website is expected: activate eligible variants/prices as needed,
then explicitly publish through the authorized command. Never correct the UI by directly editing
quantities, archive columns, or publication columns in a client.
