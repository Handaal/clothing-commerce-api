# ADR-044: Explicit first-business setup for Clerk accounts

**Superseded by [ADR-045](ADR-045-own-accounts-and-one-time-setup.md) on December 2, 2026:** Clerk was removed
and the business is now created with a one-time setup code from the POS or Admin Mobile. Kept for history.

Accepted December 2, 2026 at the owner's request. Supersedes the earlier development-only,
out-of-band provisioning restriction for this specific first-business workflow.

A signed-in person who has never had a local business membership can explicitly create their first
business in Admin Mobile. Authentication still grants no Commerce access on its own. There is no
global “first user becomes administrator” rule, tenant lookup/claim by name or email, invitation
acceptance, additional-business creation, or reactivation of removed access in this workflow.

`GET /api/v1/me/tenants` returns an empty list for a verified, unmapped Clerk account without creating
records. An unmapped POS account still fails closed. `GET /api/v1/me/business-setup` separately reports
eligibility; `POST` to the same path takes an Idempotency-Key and strict business/owner details. Both
verify a real Clerk session without an existing tenant context. Provider subjects, identity IDs,
tenant IDs, roles, permissions and scopes are never taken from a client input or Clerk metadata.

Eligibility requires either an unbound Clerk subject or an active linked identity with no membership
of any status and no previous setup. Suspended/deactivated identities, unlinked bindings and invited,
active, suspended or deactivated memberships cannot bootstrap another business through this path.
Signing in with another eligible account creates an entirely separate tenant, even for equal names.

The API's BusinessSetupService calls narrow `settings_private` RPCs. A non-login, non-bypass-RLS
`onboarding_writer` has only the required SELECT/INSERT grants and column-level UPDATE(id) grants
needed for identity row locks. It cannot update existing businesses. Its SECURITY DEFINER functions
use an empty search_path, and only service_role may execute them. Service-role credentials remain
server transport credentials; the service's verified Clerk provenance and the database eligibility
checks authorize creation. Ordinary authenticated/anonymous Data API roles cannot invoke the RPCs
or read the identity-scoped command ledger.

One transaction creates a new active Tenant, global identity/binding if absent, active owner
Membership, protected Owner/Manager/Cashier role templates, explicit permission rows, tenant-wide
AccessScope, and one owner assignment. Owner and Manager receive the active permission catalog at
creation; Cashier receives the existing eight selling/own-attendance permissions. Future permission
catalog changes do not automatically expand these roles. No brands, branches, locations, registers,
devices, credentials, media, catalog, stock, customers or transactions are invented.

An advisory transaction lock per provider subject and row locks on an existing linked identity
serialize creation. A private, identity-scoped ledger stores the normalized key, exact intent and
response. Exact replay returns the original result; changed intent conflicts and another key cannot
create a second business. Replays also require the identity/membership/tenant to remain active.
Any failure rolls identity, organization, permissions and ledger writes back together.

SDK 0.62.0 adds getBusinessSetupStatus/createBusiness and their validated contract. Mobile displays
English/Arabic setup before authenticated management routes, freezes submitted details during an
ambiguous result, retries the same key/intent and reloads tenant/context bootstrap into the dashboard
after success. Existing members with lost access receive recovery guidance. Read failures never
appear as eligibility. The form configures name, owner display name, currency, locale, country and
timezone; normal Settings and Staff workflows handle the remaining shop configuration.

Validation: `pnpm test:onboarding` owns a disposable Supabase workdir/project and tests atomicity,
eligibility, revocation, tenant separation, exact/changed replay, role grants, RLS boundaries and
concurrent duplicate submissions. Unit tests cover the service, bounded HTTP contract, SDK transport,
unmapped identity discovery, and mobile validation/retry/reload. Never use the active development
database or an archived database to run these fixtures. Apply the append-only migration with the
active-project helper described in [local Supabase](../development/supabase-local.md).

This does not create Clerk accounts, implement account merging or accept invitations. Public
production signup/billing/abuse controls remain a separate deployment decision. Amended the same day:
the first completed shop setup links the website automatically; deployment configuration can still pin a
specific tenant/brand. See [site link and media](../storefront/site-link-and-media.md).
