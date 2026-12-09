# Repository boundaries

- `clothing-commerce-api` owns domain rules, HTTP/OpenAPI contracts, SDK releases, authorization,
  PostgreSQL migrations and server storage/integration boundaries.
- `clothing-commerce-pos` owns secure Electron UI/main/preload, the durable local SQLite ledger,
  protected session/device material, connected command recovery and emergency offline sync.
- `clothing-commerce-storefront` owns shopper presentation, SEO, published catalog browsing,
  provisional cart and guest checkout/recovery through public API contracts.
- `clothing-commerce-admin-mobile` owns authorized management UX, including catalog/stock/orders/
  returns/customers/staff/reporting/settings and bounded website content management.

Repositories exchange no source imports, workspace links or absolute-path dependencies. The API's
packed SDK and HTTP(S) are the stable interface. Client caches/previews are not inventory, money,
identity or authorization truth. No client receives server-only database credentials.

The Zee root contains these independent Git repositories and scratch artifacts; commit/branch/push
per repository. See [current state](current-v1-state.md) for actual local heads and SDK pins.
