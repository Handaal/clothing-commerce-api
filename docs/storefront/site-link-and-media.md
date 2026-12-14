# Website link and photo storage

A new installation must be fully usable by its owner without a developer copying IDs or creating storage.

## Which shop the website serves

- Migration `20261202180000_storefront_site_link.sql` adds the one-row `settings_private.storefront_site`.
  A trigger on `shop_setup_progress.completed_at` links the **first** business to complete guided shop
  setup, with its setup brand as the website's home brand.
- A later business never replaces the link. The linked business completing setup again only refreshes its
  own brand. The migration adopts an existing installation only if exactly one business had completed setup.
- `GET /api/v1/storefront/site` (SDK 0.64 `getStorefrontSite()`) returns `{ site: { tenantId, brandId } }`,
  or `{ site: null }` before setup is completed or while that business/brand is inactive. These IDs are
  already public storefront request context; no authority comes from them.
- The storefront resolves this in `src/storefront/config.ts`, cached for 60 seconds. It keeps the last known
  shop during an API outage, and pages rendered while the shop is unknown never overwrite a saved bag.
- `STOREFRONT_TENANT_ID` (and optional `STOREFRONT_BRAND_ID`) are now overrides that pin a deployment to
  one specific business. A brand without a tenant is rejected.

**Security/limitation:** business creation is self-service ([ADR-044](../decisions/ADR-044-first-business-self-service.md)),
so the link is first come, first served. Have the real owner finish setup before announcing the app, or pin
`STOREFRONT_TENANT_ID`. One installation has one linked website; more websites use the pin. Moving the
link is deliberately a database-operator action, with no API for it:

```sql
update settings_private.storefront_site set tenant_id = '<tenant>', brand_id = '<brand>';
```

## Photo storage

All product, category, collection and hero images use the public `product-media` bucket.
`src/merchandising/storage-signer.ts` creates it on the first upload when it is confirmed missing: public
read, JPEG/PNG/WebP/AVIF only. An existing bucket is never changed. Uploads still need an API-issued
signed URL for a server-chosen path. If signing fails, the API logs a `[media]` line and returns
`uploadUrl: null`.

## Still configured per deployment

Network addresses and secrets: the API's database address, `API_PUBLIC_URL` and allowed origins, the storefront's
`COMMERCE_API_URL` and `STOREFRONT_MEDIA_BASE_URL`, and Admin Mobile's public API/media/storefront URLs.
After setup the owner publishes products and turns on website checkout and delivery areas in the app.

## Tests

`pnpm test:setup` (disposable database: linking, no takeover, inactive business, grants),
`tests/merchandising/storage-signer.test.ts`, the SDK test, and the storefront's
`src/storefront/config.test.ts` and `src/cart/cart-provider.test.tsx`.
