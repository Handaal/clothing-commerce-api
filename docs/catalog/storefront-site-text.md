# Storefront site text (SDK 0.52)

## Purpose

Store owners edit **every piece of website copy** that is not a product or the home hero, from Admin
Mobile (Website → Site text) or the POS (Website Management → Site text), without a code change or deploy:

- store name, search-engine/share title and description;
- promo bar messages (or the automatic live ones, or none);
- home section labels, titles and link texts; the empty-store message; the brand note (with its button);
  the drop-alert sign-up box;
- the four home page promise boxes (cash on delivery, delivery, returns, help), each with a show/hide
  switch (SDK 0.77);
- footer tagline;
- contact email, WhatsApp number, opening hours and the Contact page text;
- the FAQ, Terms and Shipping & returns pages (title, intro, and their questions / sections).

The **layout stays code**: which sections exist, their order and styling belong to the Storefront.

## How it works

- **One document per tenant**: `public.storefront_site_text (tenant_id, document jsonb)`, migration
  `20261124120000_storefront_site_text.sql`. Deny-by-default RLS; the API reads/writes only through
  `catalog_private.storefront_site_text_detail`, `upsert_storefront_site_text` and
  `public_storefront_site_text` (active tenants only). The DB enforces "object" + a 128 KiB ceiling.
- **The shape is the Zod contract** `src/contracts/storefront/site-text.ts` (`SiteTextSchema`, strict:
  known keys, lengths, safe links, email, WhatsApp digits). Every key is optional; missing/null = the
  Storefront's built-in text. Lists: `null` = built-in, `[]` = deliberately empty (e.g. no promo bar).
  The service drops nulls before storing.
- **Endpoints**: `GET/PUT /api/v1/storefront-site-text` (tenant-wide `catalog.author`, PUT is the whole
  document with `Idempotency-Key`); public `GET /api/v1/storefront/site-text?tenantId=`. A stored document
  that no longer parses is served as `{}` so the website never breaks.
- **SDK** (`packages/sdk/src/site-text.ts`) is the single definition for all three channels:
  `SITE_TEXT_GROUPS` / `SITE_TEXT_FIELDS` (editor sections and fields with English + Arabic labels and
  hints), `SITE_TEXT_DEFAULTS` + default FAQ/Terms/Shipping lists (the built-in copy), `resolveSiteText`
  (admin value else default, `{storeName}` filled), `parseSiteTextBody` (plain text → paragraphs,
  "- " bullets, `[label](/path|https://…)` links; anything else stays text), and the editor helpers
  `siteTextToForm` / `validateSiteTextForm` / `siteTextIssueMessage` / `buildSiteTextRequest`.
  Labels live in the SDK (unlike other forms' language-neutral codes) because the field list is long and
  must stay identical in both apps.
- **Storefront** loads it once per request (`src/storefront/site-text.ts`, 60 s revalidate) and renders
  body text with `SiteTextBody` (no HTML, only safe links). `{returnWindow}` on the Shipping page is the
  live return-window sentence. Contact email/WhatsApp fall back to `STOREFRONT_SUPPORT_EMAIL` /
  `STOREFRONT_WHATSAPP_NUMBER` when the store has not set them.

## Home page promise boxes (SDK 0.77)

- Texts are the `trust*` keys, in English and Arabic like every other text. `SITE_TEXT_BOXES` lists the
  boxes and their fields; both editors draw one block per box. The help box has two versions, with and
  without a WhatsApp number.
- `{freeDeliveryOver}`, `{deliveryFrom}` and `{returnDays}` are filled in by the Storefront from live
  settings. If the store has not set that amount, the website uses wording without one.
- `hiddenBoxes` (`cod`, `delivery`, `returns`, `help`) holds the boxes switched off, for both languages.
  Omitted on a PUT keeps the saved choice; `[]` or `null` shows all.
- The website also leaves out a promise that is untrue: cash on delivery when the brand has it off
  (`cashOnDelivery` in the public delivery options, migration
  `20261215120000_delivery_options_cash_on_delivery.sql`), and returns when the store does not accept them.
- The document schema is strict, so a client with an older SDK cannot read a document that uses the new
  keys. Update the Storefront, POS and Admin Mobile before editing the boxes.

## Testing

- Contract/SDK unit tests: `packages/sdk/src/site-text.test.ts` (catalog covers every contract key, defaults
  satisfy the contract, parsing, validation).
- HTTP: `pnpm test:website:http` (M12–M14: empty document, every field kind round-trips, invalid values and
  unauthorized operators refused).
- Cross-channel: from this repo,
  `node scripts/test-offline-pos-http-isolated.mjs --dir tests/website-management-http --exec ../website-site-text-acceptance.mjs`
  drives the real Admin Mobile screen, then the real POS Website desk, then starts the real Storefront and
  checks the rendered pages (workspace-root script, not part of this repo).

## Limitations

- Website copy is single-language (English) today; the editor labels are bilingual, the content is not.
- Last save wins if two people edit at the same time (no version check), like the home-page content.
- Changes reach the website within the 60 s cache window.
