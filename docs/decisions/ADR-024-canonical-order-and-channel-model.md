# ADR-024: Canonical Order and Channel Model

- Status: Accepted
- Date: 2026-08-25

## Context

POS and ONLINE both produce sales. The platform's foundational rule is one commerce core with one
order domain (AGENTS.md #9). A naive design would fork POS and ONLINE into separate order tables, or add
a second `Sale` entity distinct from `Order`.

## Decision

- The **Order aggregate (`orders` + `order_lines`) is the sales record.** There is no separate `Sale`
  table; `channel` + lifecycle describe the single canonical model.
- `channel ∈ {pos, online}` records only where the order was initiated. A stable CHECK, extendable
  additively for future channels; `admin`/`marketplace`/`wholesale` are not implemented.
- An Order belongs to exactly **one Tenant, one Brand, one currency**, and has one or more lines.
- Single-brand is enforced **declaratively** (no trigger): lines carry `brand_id` + `product_id` and a
  composite FK chain ties each line's variant to the order's brand (requires additive
  `products(tenant_id,brand_id,id)` unique).
- POS orders carry `branch_id` (server-resolved from the register) and `register_id`; ONLINE orders
  carry neither. `branch_id` is the commercial/operational origin, **not** a fulfillment location —
  there is no `inventory_location_id` on the order. A CHECK and a `(tenant_id,branch_id,register_id)`
  composite FK enforce this.

## Alternatives rejected

- **Separate POSOrder/OnlineOrder tables:** forks the canonical domain and duplicates every downstream
  integration.
- **A separate `Sale` entity:** an Order already models the commercial transaction; a second table adds
  ambiguity with no benefit.
- **Cross-brand orders:** rejected for coherent receipts, branding, accounting, and returns; would
  require a later multi-brand-basket design with explicit tax/accounting cost.
- **`inventory_location_id` on the order:** over-constrains ONLINE (later split/multi-location
  fulfillment) and conflates commercial origin with physical fulfillment.

## Amendment (2026-11-28): mixed-brand orders

- Status: Accepted (owner decision). Supersedes the single-brand bullets above and the
  "Cross-brand orders" rejection.
- **Context:** the business buys stock from many brands and sells it itself; nothing is owed to a
  brand after purchase. Brand is only a **reporting dimension** ("how many items sold per brand"), so a
  single POS sale or storefront checkout must accept lines from any brands.
- **Decision:**
  - `order_lines.brand_id` is the line's **own product brand** (still enforced by the composite FK
    `order_lines(tenant_id, brand_id, product_id) -> products(tenant_id, brand_id, id)`). The FK that
    forced `line.brand_id = order.brand_id` is dropped; lines reference their order by
    `(tenant_id, order_id)`.
  - `orders.brand_id` stays NOT NULL as the order's **home brand**: the storefront brand whose
    checkout/delivery settings were used (ONLINE) or the first line's brand (POS). Receipts, order
    numbering, order routing/authorization and return requests keep using it.
  - **Branch brand carriage is not a sale gate.** `branch_brands` no longer restricts what a POS sale
    or staff-created POS order may contain (stock at the location decides), and the offline grant
    catalog includes every brand's products. Retired codes, kept in the error enums for SDK
    compatibility but never raised: `PS023` / `BRAND_NOT_AVAILABLE_AT_BRANCH`, `PS024` /
    `CROSS_BRAND_ORDER`. Staff-created ONLINE orders authorize `order.create` against **every** brand
    in the basket.
  - Storefront checkout sells any published product of the tenant; brand-scoped promotions are
    eligible when any basket line is of that brand.
  - The brand sales report attributes each line to its own brand (order discount shared pro rata) and
    reports `itemsSold`.
- **Migration:** `supabase/migrations/20261128170000_mixed_brand_orders.sql`. `create_order` reads each
  line's brand from the line JSON key `brand_id` (falling back to the home brand for legacy callers).
