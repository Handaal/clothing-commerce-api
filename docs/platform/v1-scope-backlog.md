# V1 scope and remaining work

**Implementation review: 2026-12-02.** Use [current V1 state](current-v1-state.md) for the working
branches/SDK pins and [recent work](recent-work.md) for dated evidence. The
[earlier requirement/status snapshot](history/backlog-before-2026-12-02.md) preserves the original
agreed scope; updating the inventory does not remove requirements or declare client acceptance.
Owner decisions such as ADR-042 section 13 supersede earlier offline scope.

## Implementation inventory

"Implemented" means represented in the reviewed local code, not fully device-tested, merged,
deployed, or accepted by the client.

| Area                  | Implemented locally                                                                                                                              | Remaining work or decision                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Catalog/inventory     | Authoring, media/publication, options/categories/collections/vendors, receive/adjust/transfer, barcodes, low-stock setting, archive/reactivation | Full operational/device acceptance; any new procurement scope                                       |
| Customers             | Guest contacts, POS attachment, management/history, balances/paydowns/reminders, same-phone alias merge                                          | Verified shopper-account/authentication scope and implementation                                    |
| Online sales          | Browse/cart/COD checkout/confirmation, delivery fees, public tracking, requests and sign-ups                                                     | Full checkout runtime acceptance and production readiness                                           |
| Online payment        | Provider-neutral seams and manual/COD payment recording                                                                                          | Select provider/capture semantics and implement/validate processor integration                      |
| Returns/refunds       | API, POS and management workflows, eligibility/disposition, manual settlement and public request triage                                          | Final production policy, processor refunds and current runtime acceptance                           |
| Suppliers             | Supplier UI/API, purchase/receiving history, recorded costs, dues/payments/reminders                                                             | Procurement/Purchase Orders; historical accounting scope                                            |
| Promotions/discounts  | Server quotes/redemption, sales/Buy-X-Get-Y, codes, connected cashier discount                                                                   | Complete current sale/refund/replay acceptance; any approval-cap rules require an explicit decision |
| Staff                 | No-sign-in/POS accounts, membership/role-scope assignment, compensation, attendance/payroll                                                      | Refresh changed Add Staff runtime acceptance; role/permission authoring remains separate            |
| Reporting             | Summary/domain reports, owner dashboard, CSV, profitability/insights/daily sales; POS PDF/Excel presentation exports                             | Current runtime/accuracy acceptance; scheduled/scoped reporting and historical COGS not implied     |
| POS settings          | Register/receipt identity, device/session security, business settings and desktop controls                                                       | Cash-drawer/session configuration and fiscal hardware requirements from original scope              |
| Business/org settings | Business/brand/branch/warehouse/location/register/device writes with immutable-history rules                                                     | Production configuration and remaining scope-specific acceptance                                    |
| Online fulfillment    | Authorized fulfillment/cancellation, explicit COD collection/delivered state                                                                     | Carrier/shipping integration and production workflow decisions                                      |
| Multi-brand/branch    | Shared/scoped data, selectors and mixed-brand orders with per-line attribution                                                                   | Current multi-business/device acceptance and usability review                                       |

## Immediate implementation follow-ups

- Mobile global search must distinguish a failed read from no matches.
- Mobile navigation counters/seen-order isolation is fixed, including failed first loads, sign-out,
  capability changes and late responses. Related SDK-confirmed mutations also invalidate caches
  and immediately refresh affected badges, with sequence guards against older reads.
- Keep the remaining search fix scoped and add its failure coverage.

## Validation and launch work

The December 2 review passed all four TypeScript/lint checks, 2,379 unit/authorization tests
(with client reruns at two workers), and selected isolated catalog/settings/reporting/customer
persistence checks. These are not a full release gate.

Remaining validation includes `pnpm validate:release`, the complete applicable HTTP/RLS matrix,
actual Android/iOS/browser workflows, packaged Electron durability/crash recovery, cross-channel
stock/order/refund behavior, and refreshed staff creation acceptance.
Production tax/fiscal rules, payment-provider integration, deployment/backup/monitoring operations,
and client acceptance require explicit completion/evidence before launch.

## Scope discipline

One commerce core, tenant isolation, server authorization, append-only inventory/financial history,
and exact replay remain mandatory. Mobile is management-only; Storefront is the shopper channel;
POS owns cashier/local offline operations. Preserve the current working trees and independent
repositories. Do not revive retired offline stock partitions/returns/quotas from old roadmap notes
or label an implemented domain "missing" merely because its first phase document predates it.
