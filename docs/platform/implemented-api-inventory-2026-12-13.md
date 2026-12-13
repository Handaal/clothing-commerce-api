# Zee implemented API route inventory

**Reviewed:** December 13, 2026. Generated from explicitly exported HTTP handlers in `app/api/v1/**/route.ts` in the current API working tree. Excludes OPTIONS and storefront-app proxy routes.

> Written on SDK 0.78.0, before the December 14 fixes. SDK 0.79.0 added routes and features on top; see
> [recent work](recent-work.md#role-audit-fixes--december-14-sdk-0790).

[Main capabilities report](implemented-capabilities-2026-12-13.md)

The source contains **210 route files and 264 HTTP operations**. Generated OpenAPI contains **184 paths and 230 operations**. 34 source operations are missing from that specification.

A handler is evidence of a transport surface, not of enabled business behavior. In particular, offline return/grant handlers are disabled, stock-channel initialization/allocation is retired, offline PIN/voucher behavior requires server opt-in, and generic offline intents are policy-controlled infrastructure. Legacy staff identity lookup also remains alongside current username/PIN and no-login staff workflows. Consult the main report for these distinctions.

## Operations absent from generated OpenAPI

| Method | Source route                                                                                                         |
| ------ | -------------------------------------------------------------------------------------------------------------------- |
| GET    | [`/api/v1/attendance`](../../app/api/v1/attendance/route.ts)                                                         |
| GET    | [`/api/v1/attendance/adjustments`](../../app/api/v1/attendance/adjustments/route.ts)                                 |
| POST   | [`/api/v1/attendance/adjustments`](../../app/api/v1/attendance/adjustments/route.ts)                                 |
| DELETE | [`/api/v1/attendance/adjustments/{adjustmentId}`](../../app/api/v1/attendance/adjustments/[adjustmentId]/route.ts)   |
| POST   | [`/api/v1/attendance/clock-in`](../../app/api/v1/attendance/clock-in/route.ts)                                       |
| POST   | [`/api/v1/attendance/clock-out`](../../app/api/v1/attendance/clock-out/route.ts)                                     |
| GET    | [`/api/v1/attendance/compensation/{membershipId}`](../../app/api/v1/attendance/compensation/[membershipId]/route.ts) |
| PUT    | [`/api/v1/attendance/compensation/{membershipId}`](../../app/api/v1/attendance/compensation/[membershipId]/route.ts) |
| POST   | [`/api/v1/attendance/entries`](../../app/api/v1/attendance/entries/route.ts)                                         |
| PATCH  | [`/api/v1/attendance/entries/{entryId}`](../../app/api/v1/attendance/entries/[entryId]/route.ts)                     |
| DELETE | [`/api/v1/attendance/entries/{entryId}`](../../app/api/v1/attendance/entries/[entryId]/route.ts)                     |
| POST   | [`/api/v1/attendance/leave/end`](../../app/api/v1/attendance/leave/end/route.ts)                                     |
| POST   | [`/api/v1/attendance/leave/start`](../../app/api/v1/attendance/leave/start/route.ts)                                 |
| GET    | [`/api/v1/attendance/leaves`](../../app/api/v1/attendance/leaves/route.ts)                                           |
| GET    | [`/api/v1/attendance/me`](../../app/api/v1/attendance/me/route.ts)                                                   |
| GET    | [`/api/v1/attendance/payroll`](../../app/api/v1/attendance/payroll/route.ts)                                         |
| GET    | [`/api/v1/attendance/settings`](../../app/api/v1/attendance/settings/route.ts)                                       |
| PUT    | [`/api/v1/attendance/settings`](../../app/api/v1/attendance/settings/route.ts)                                       |
| GET    | [`/api/v1/customers`](../../app/api/v1/customers/route.ts)                                                           |
| GET    | [`/api/v1/customers/{customerId}`](../../app/api/v1/customers/[customerId]/route.ts)                                 |
| GET    | [`/api/v1/customers/{customerId}/orders`](../../app/api/v1/customers/[customerId]/orders/route.ts)                   |
| GET    | [`/api/v1/customers/{customerId}/payments`](../../app/api/v1/customers/[customerId]/payments/route.ts)               |
| POST   | [`/api/v1/customers/{customerId}/payments`](../../app/api/v1/customers/[customerId]/payments/route.ts)               |
| GET    | [`/api/v1/customers/dues`](../../app/api/v1/customers/dues/route.ts)                                                 |
| GET    | [`/api/v1/customers/lookup`](../../app/api/v1/customers/lookup/route.ts)                                             |
| GET    | [`/api/v1/customers/reminders`](../../app/api/v1/customers/reminders/route.ts)                                       |
| POST   | [`/api/v1/customers/reminders`](../../app/api/v1/customers/reminders/route.ts)                                       |
| PATCH  | [`/api/v1/customers/reminders/{reminderId}`](../../app/api/v1/customers/reminders/[reminderId]/route.ts)             |
| DELETE | [`/api/v1/customers/reminders/{reminderId}`](../../app/api/v1/customers/reminders/[reminderId]/route.ts)             |
| POST   | [`/api/v1/pos/auth/login`](../../app/api/v1/pos/auth/login/route.ts)                                                 |
| GET    | [`/api/v1/pos/staff-logins`](../../app/api/v1/pos/staff-logins/route.ts)                                             |
| POST   | [`/api/v1/pos/staff-logins`](../../app/api/v1/pos/staff-logins/route.ts)                                             |
| PATCH  | [`/api/v1/pos/staff-logins/{membershipId}`](../../app/api/v1/pos/staff-logins/[membershipId]/route.ts)               |
| PUT    | [`/api/v1/pos/staff-logins/{membershipId}/pin`](../../app/api/v1/pos/staff-logins/[membershipId]/pin/route.ts)       |

## Complete source inventory

Each row groups the implemented methods for one route file. ?Yes? means all of that row's methods are represented in the current generated specification. It does not validate the accuracy of its summaries.

### attendance

| Methods       | Route and handler source                                                                                             | All methods in OpenAPI |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET           | [`/api/v1/attendance`](../../app/api/v1/attendance/route.ts)                                                         | No                     |
| GET, POST     | [`/api/v1/attendance/adjustments`](../../app/api/v1/attendance/adjustments/route.ts)                                 | No                     |
| DELETE        | [`/api/v1/attendance/adjustments/{adjustmentId}`](../../app/api/v1/attendance/adjustments/[adjustmentId]/route.ts)   | No                     |
| POST          | [`/api/v1/attendance/clock-in`](../../app/api/v1/attendance/clock-in/route.ts)                                       | No                     |
| POST          | [`/api/v1/attendance/clock-out`](../../app/api/v1/attendance/clock-out/route.ts)                                     | No                     |
| POST          | [`/api/v1/attendance/clock-out-all`](../../app/api/v1/attendance/clock-out-all/route.ts)                             | Yes                    |
| GET, PUT      | [`/api/v1/attendance/compensation/{membershipId}`](../../app/api/v1/attendance/compensation/[membershipId]/route.ts) | No                     |
| POST          | [`/api/v1/attendance/entries`](../../app/api/v1/attendance/entries/route.ts)                                         | No                     |
| PATCH, DELETE | [`/api/v1/attendance/entries/{entryId}`](../../app/api/v1/attendance/entries/[entryId]/route.ts)                     | No                     |
| POST          | [`/api/v1/attendance/leave/end`](../../app/api/v1/attendance/leave/end/route.ts)                                     | No                     |
| POST          | [`/api/v1/attendance/leave/start`](../../app/api/v1/attendance/leave/start/route.ts)                                 | No                     |
| GET           | [`/api/v1/attendance/leaves`](../../app/api/v1/attendance/leaves/route.ts)                                           | No                     |
| GET           | [`/api/v1/attendance/me`](../../app/api/v1/attendance/me/route.ts)                                                   | No                     |
| GET           | [`/api/v1/attendance/payroll`](../../app/api/v1/attendance/payroll/route.ts)                                         | No                     |
| GET, PUT      | [`/api/v1/attendance/payroll-cycle`](../../app/api/v1/attendance/payroll-cycle/route.ts)                             | Yes                    |
| GET           | [`/api/v1/attendance/payroll-cycle/due`](../../app/api/v1/attendance/payroll-cycle/due/route.ts)                     | Yes                    |
| POST          | [`/api/v1/attendance/payroll-cycle/pay`](../../app/api/v1/attendance/payroll-cycle/pay/route.ts)                     | Yes                    |
| GET, PUT      | [`/api/v1/attendance/settings`](../../app/api/v1/attendance/settings/route.ts)                                       | No                     |

### auth

| Methods | Route and handler source                                         | All methods in OpenAPI |
| ------- | ---------------------------------------------------------------- | ---------------------- |
| POST    | [`/api/v1/auth/login`](../../app/api/v1/auth/login/route.ts)     | Yes                    |
| POST    | [`/api/v1/auth/logout`](../../app/api/v1/auth/logout/route.ts)   | Yes                    |
| POST    | [`/api/v1/auth/recover`](../../app/api/v1/auth/recover/route.ts) | Yes                    |

### catalog-images

| Methods | Route and handler source                                                                         | All methods in OpenAPI |
| ------- | ------------------------------------------------------------------------------------------------ | ---------------------- |
| POST    | [`/api/v1/catalog-images/upload-intent`](../../app/api/v1/catalog-images/upload-intent/route.ts) | Yes                    |

### categories

| Methods   | Route and handler source                                                                                     | All methods in OpenAPI |
| --------- | ------------------------------------------------------------------------------------------------------------ | ---------------------- |
| GET, POST | [`/api/v1/categories`](../../app/api/v1/categories/route.ts)                                                 | Yes                    |
| PATCH     | [`/api/v1/categories/{categoryId}`](../../app/api/v1/categories/[categoryId]/route.ts)                       | Yes                    |
| PUT       | [`/api/v1/categories/{categoryId}/image`](../../app/api/v1/categories/[categoryId]/image/route.ts)           | Yes                    |
| PUT       | [`/api/v1/categories/{categoryId}/size-guide`](../../app/api/v1/categories/[categoryId]/size-guide/route.ts) | Yes                    |
| POST      | [`/api/v1/categories/{categoryId}/status`](../../app/api/v1/categories/[categoryId]/status/route.ts)         | Yes                    |

### collections

| Methods    | Route and handler source                                                                                       | All methods in OpenAPI |
| ---------- | -------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET, POST  | [`/api/v1/collections`](../../app/api/v1/collections/route.ts)                                                 | Yes                    |
| GET, PATCH | [`/api/v1/collections/{collectionId}`](../../app/api/v1/collections/[collectionId]/route.ts)                   | Yes                    |
| PUT        | [`/api/v1/collections/{collectionId}/image`](../../app/api/v1/collections/[collectionId]/image/route.ts)       | Yes                    |
| PUT        | [`/api/v1/collections/{collectionId}/products`](../../app/api/v1/collections/[collectionId]/products/route.ts) | Yes                    |
| POST       | [`/api/v1/collections/{collectionId}/status`](../../app/api/v1/collections/[collectionId]/status/route.ts)     | Yes                    |

### customers

| Methods       | Route and handler source                                                                                 | All methods in OpenAPI |
| ------------- | -------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET           | [`/api/v1/customers`](../../app/api/v1/customers/route.ts)                                               | No                     |
| GET           | [`/api/v1/customers/{customerId}`](../../app/api/v1/customers/[customerId]/route.ts)                     | No                     |
| GET           | [`/api/v1/customers/{customerId}/orders`](../../app/api/v1/customers/[customerId]/orders/route.ts)       | No                     |
| GET, POST     | [`/api/v1/customers/{customerId}/payments`](../../app/api/v1/customers/[customerId]/payments/route.ts)   | No                     |
| GET           | [`/api/v1/customers/dues`](../../app/api/v1/customers/dues/route.ts)                                     | No                     |
| GET           | [`/api/v1/customers/lookup`](../../app/api/v1/customers/lookup/route.ts)                                 | No                     |
| GET, POST     | [`/api/v1/customers/reminders`](../../app/api/v1/customers/reminders/route.ts)                           | No                     |
| PATCH, DELETE | [`/api/v1/customers/reminders/{reminderId}`](../../app/api/v1/customers/reminders/[reminderId]/route.ts) | No                     |

### health

| Methods | Route and handler source                             | All methods in OpenAPI |
| ------- | ---------------------------------------------------- | ---------------------- |
| GET     | [`/api/v1/health`](../../app/api/v1/health/route.ts) | Yes                    |

### inventory

| Methods | Route and handler source                                                                             | All methods in OpenAPI |
| ------- | ---------------------------------------------------------------------------------------------------- | ---------------------- |
| GET     | [`/api/v1/inventory`](../../app/api/v1/inventory/route.ts)                                           | Yes                    |
| POST    | [`/api/v1/inventory/adjustments`](../../app/api/v1/inventory/adjustments/route.ts)                   | Yes                    |
| GET     | [`/api/v1/inventory/channels`](../../app/api/v1/inventory/channels/route.ts)                         | Yes                    |
| POST    | [`/api/v1/inventory/channels/allocations`](../../app/api/v1/inventory/channels/allocations/route.ts) | Yes                    |
| POST    | [`/api/v1/inventory/channels/initialize`](../../app/api/v1/inventory/channels/initialize/route.ts)   | Yes                    |
| POST    | [`/api/v1/inventory/receipts`](../../app/api/v1/inventory/receipts/route.ts)                         | Yes                    |
| POST    | [`/api/v1/inventory/transfers`](../../app/api/v1/inventory/transfers/route.ts)                       | Yes                    |

### license

| Methods   | Route and handler source                               | All methods in OpenAPI |
| --------- | ------------------------------------------------------ | ---------------------- |
| GET, POST | [`/api/v1/license`](../../app/api/v1/license/route.ts) | Yes                    |

### me

| Methods     | Route and handler source                                                 | All methods in OpenAPI |
| ----------- | ------------------------------------------------------------------------ | ---------------------- |
| GET         | [`/api/v1/me/context`](../../app/api/v1/me/context/route.ts)             | Yes                    |
| POST        | [`/api/v1/me/password`](../../app/api/v1/me/password/route.ts)           | Yes                    |
| PUT, DELETE | [`/api/v1/me/push-device`](../../app/api/v1/me/push-device/route.ts)     | Yes                    |
| POST        | [`/api/v1/me/recovery-code`](../../app/api/v1/me/recovery-code/route.ts) | Yes                    |
| GET         | [`/api/v1/me/tenants`](../../app/api/v1/me/tenants/route.ts)             | Yes                    |

### orders

| Methods   | Route and handler source                                                                                       | All methods in OpenAPI |
| --------- | -------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET       | [`/api/v1/orders`](../../app/api/v1/orders/route.ts)                                                           | Yes                    |
| GET       | [`/api/v1/orders/{orderId}`](../../app/api/v1/orders/[orderId]/route.ts)                                       | Yes                    |
| POST      | [`/api/v1/orders/{orderId}/cancel`](../../app/api/v1/orders/[orderId]/cancel/route.ts)                         | Yes                    |
| POST      | [`/api/v1/orders/{orderId}/collect-payment`](../../app/api/v1/orders/[orderId]/collect-payment/route.ts)       | Yes                    |
| POST      | [`/api/v1/orders/{orderId}/confirm`](../../app/api/v1/orders/[orderId]/confirm/route.ts)                       | Yes                    |
| POST      | [`/api/v1/orders/{orderId}/fulfillments`](../../app/api/v1/orders/[orderId]/fulfillments/route.ts)             | Yes                    |
| GET       | [`/api/v1/orders/{orderId}/return-eligibility`](../../app/api/v1/orders/[orderId]/return-eligibility/route.ts) | Yes                    |
| GET, POST | [`/api/v1/orders/{orderId}/returns`](../../app/api/v1/orders/[orderId]/returns/route.ts)                       | Yes                    |

### pos

| Methods   | Route and handler source                                                                                                                 | All methods in OpenAPI |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| POST      | [`/api/v1/pos/approvals`](../../app/api/v1/pos/approvals/route.ts)                                                                       | Yes                    |
| POST      | [`/api/v1/pos/auth/login`](../../app/api/v1/pos/auth/login/route.ts)                                                                     | No                     |
| GET       | [`/api/v1/pos/availability`](../../app/api/v1/pos/availability/route.ts)                                                                 | Yes                    |
| PUT       | [`/api/v1/pos/cash-shifts/{shiftId}/close`](../../app/api/v1/pos/cash-shifts/[shiftId]/close/route.ts)                                   | Yes                    |
| PUT       | [`/api/v1/pos/cash-shifts/{shiftId}/movements/{movementId}`](../../app/api/v1/pos/cash-shifts/[shiftId]/movements/[movementId]/route.ts) | Yes                    |
| PUT       | [`/api/v1/pos/cash-shifts/{shiftId}/open`](../../app/api/v1/pos/cash-shifts/[shiftId]/open/route.ts)                                     | Yes                    |
| GET       | [`/api/v1/pos/cash-shifts/current`](../../app/api/v1/pos/cash-shifts/current/route.ts)                                                   | Yes                    |
| GET       | [`/api/v1/pos/context`](../../app/api/v1/pos/context/route.ts)                                                                           | Yes                    |
| POST      | [`/api/v1/pos/devices`](../../app/api/v1/pos/devices/route.ts)                                                                           | Yes                    |
| POST      | [`/api/v1/pos/devices/{deviceId}/credentials`](../../app/api/v1/pos/devices/[deviceId]/credentials/route.ts)                             | Yes                    |
| POST      | [`/api/v1/pos/devices/{deviceId}/revoke`](../../app/api/v1/pos/devices/[deviceId]/revoke/route.ts)                                       | Yes                    |
| POST      | [`/api/v1/pos/offline-attendance`](../../app/api/v1/pos/offline-attendance/route.ts)                                                     | Yes                    |
| POST      | [`/api/v1/pos/offline-bootstrap`](../../app/api/v1/pos/offline-bootstrap/route.ts)                                                       | Yes                    |
| POST      | [`/api/v1/pos/offline-customer-payments`](../../app/api/v1/pos/offline-customer-payments/route.ts)                                       | Yes                    |
| POST      | [`/api/v1/pos/offline-customers`](../../app/api/v1/pos/offline-customers/route.ts)                                                       | Yes                    |
| POST      | [`/api/v1/pos/offline-intents`](../../app/api/v1/pos/offline-intents/route.ts)                                                           | Yes                    |
| POST      | [`/api/v1/pos/offline-pin-enrollments`](../../app/api/v1/pos/offline-pin-enrollments/route.ts)                                           | Yes                    |
| POST      | [`/api/v1/pos/offline-pin-enrollments/revoke`](../../app/api/v1/pos/offline-pin-enrollments/revoke/route.ts)                             | Yes                    |
| POST      | [`/api/v1/pos/offline-return-grants`](../../app/api/v1/pos/offline-return-grants/route.ts)                                               | Yes                    |
| POST      | [`/api/v1/pos/offline-returns`](../../app/api/v1/pos/offline-returns/route.ts)                                                           | Yes                    |
| POST      | [`/api/v1/pos/offline-sale-holds`](../../app/api/v1/pos/offline-sale-holds/route.ts)                                                     | Yes                    |
| POST      | [`/api/v1/pos/offline-sales`](../../app/api/v1/pos/offline-sales/route.ts)                                                               | Yes                    |
| PUT       | [`/api/v1/pos/override-password`](../../app/api/v1/pos/override-password/route.ts)                                                       | Yes                    |
| POST      | [`/api/v1/pos/quote`](../../app/api/v1/pos/quote/route.ts)                                                                               | Yes                    |
| POST      | [`/api/v1/pos/sales`](../../app/api/v1/pos/sales/route.ts)                                                                               | Yes                    |
| GET, POST | [`/api/v1/pos/staff-logins`](../../app/api/v1/pos/staff-logins/route.ts)                                                                 | No                     |
| PATCH     | [`/api/v1/pos/staff-logins/{membershipId}`](../../app/api/v1/pos/staff-logins/[membershipId]/route.ts)                                   | No                     |
| PUT       | [`/api/v1/pos/staff-logins/{membershipId}/pin`](../../app/api/v1/pos/staff-logins/[membershipId]/pin/route.ts)                           | No                     |
| GET       | [`/api/v1/pos/sync-conflicts`](../../app/api/v1/pos/sync-conflicts/route.ts)                                                             | Yes                    |

### products

| Methods       | Route and handler source                                                                                                                   | All methods in OpenAPI |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| GET, POST     | [`/api/v1/products`](../../app/api/v1/products/route.ts)                                                                                   | Yes                    |
| GET, PATCH    | [`/api/v1/products/{productId}`](../../app/api/v1/products/[productId]/route.ts)                                                           | Yes                    |
| PUT           | [`/api/v1/products/{productId}/categories`](../../app/api/v1/products/[productId]/categories/route.ts)                                     | Yes                    |
| GET, POST     | [`/api/v1/products/{productId}/media`](../../app/api/v1/products/[productId]/media/route.ts)                                               | Yes                    |
| DELETE, PATCH | [`/api/v1/products/{productId}/media/{mediaId}`](../../app/api/v1/products/[productId]/media/[mediaId]/route.ts)                           | Yes                    |
| PUT           | [`/api/v1/products/{productId}/media/order`](../../app/api/v1/products/[productId]/media/order/route.ts)                                   | Yes                    |
| POST          | [`/api/v1/products/{productId}/media/upload-intent`](../../app/api/v1/products/[productId]/media/upload-intent/route.ts)                   | Yes                    |
| PATCH         | [`/api/v1/products/{productId}/option-values`](../../app/api/v1/products/[productId]/option-values/route.ts)                               | Yes                    |
| POST, DELETE  | [`/api/v1/products/{productId}/publication`](../../app/api/v1/products/[productId]/publication/route.ts)                                   | Yes                    |
| POST          | [`/api/v1/products/{productId}/status`](../../app/api/v1/products/[productId]/status/route.ts)                                             | Yes                    |
| POST          | [`/api/v1/products/{productId}/variants`](../../app/api/v1/products/[productId]/variants/route.ts)                                         | Yes                    |
| PUT           | [`/api/v1/products/{productId}/variants/{variantId}/options`](../../app/api/v1/products/[productId]/variants/[variantId]/options/route.ts) | Yes                    |
| PUT           | [`/api/v1/products/{productId}/vendor`](../../app/api/v1/products/[productId]/vendor/route.ts)                                             | Yes                    |

### promotions

| Methods            | Route and handler source                                                                                                                       | All methods in OpenAPI |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET, POST          | [`/api/v1/promotions`](../../app/api/v1/promotions/route.ts)                                                                                   | Yes                    |
| GET, PATCH, DELETE | [`/api/v1/promotions/{promotionId}`](../../app/api/v1/promotions/[promotionId]/route.ts)                                                       | Yes                    |
| GET                | [`/api/v1/promotions/{promotionId}/channel-policies`](../../app/api/v1/promotions/[promotionId]/channel-policies/route.ts)                     | Yes                    |
| PUT                | [`/api/v1/promotions/{promotionId}/channel-policies/{channel}`](../../app/api/v1/promotions/[promotionId]/channel-policies/[channel]/route.ts) | Yes                    |
| POST               | [`/api/v1/promotions/{promotionId}/codes`](../../app/api/v1/promotions/[promotionId]/codes/route.ts)                                           | Yes                    |
| POST               | [`/api/v1/promotions/{promotionId}/status`](../../app/api/v1/promotions/[promotionId]/status/route.ts)                                         | Yes                    |
| PUT                | [`/api/v1/promotions/codes/{codeId}/channel-limits/{channel}`](../../app/api/v1/promotions/codes/[codeId]/channel-limits/[channel]/route.ts)   | Yes                    |
| POST               | [`/api/v1/promotions/codes/{codeId}/status`](../../app/api/v1/promotions/codes/[codeId]/status/route.ts)                                       | Yes                    |
| GET                | [`/api/v1/promotions/offline-exceptions`](../../app/api/v1/promotions/offline-exceptions/route.ts)                                             | Yes                    |

### reports

| Methods | Route and handler source                                                                                           | All methods in OpenAPI |
| ------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| GET     | [`/api/v1/reports/cash-shifts`](../../app/api/v1/reports/cash-shifts/route.ts)                                     | Yes                    |
| GET     | [`/api/v1/reports/daily-sales`](../../app/api/v1/reports/daily-sales/route.ts)                                     | Yes                    |
| GET     | [`/api/v1/reports/export`](../../app/api/v1/reports/export/route.ts)                                               | Yes                    |
| GET     | [`/api/v1/reports/insights`](../../app/api/v1/reports/insights/route.ts)                                           | Yes                    |
| GET     | [`/api/v1/reports/inventory`](../../app/api/v1/reports/inventory/route.ts)                                         | Yes                    |
| GET     | [`/api/v1/reports/product-lifecycle`](../../app/api/v1/reports/product-lifecycle/route.ts)                         | Yes                    |
| GET     | [`/api/v1/reports/product-lifecycle/{productId}`](../../app/api/v1/reports/product-lifecycle/[productId]/route.ts) | Yes                    |
| GET     | [`/api/v1/reports/products`](../../app/api/v1/reports/products/route.ts)                                           | Yes                    |
| GET     | [`/api/v1/reports/profitability`](../../app/api/v1/reports/profitability/route.ts)                                 | Yes                    |
| GET     | [`/api/v1/reports/promotions`](../../app/api/v1/reports/promotions/route.ts)                                       | Yes                    |
| GET     | [`/api/v1/reports/returns`](../../app/api/v1/reports/returns/route.ts)                                             | Yes                    |
| GET     | [`/api/v1/reports/sales`](../../app/api/v1/reports/sales/route.ts)                                                 | Yes                    |
| GET     | [`/api/v1/reports/summary`](../../app/api/v1/reports/summary/route.ts)                                             | Yes                    |
| GET     | [`/api/v1/reports/suppliers`](../../app/api/v1/reports/suppliers/route.ts)                                         | Yes                    |

### return-requests

| Methods | Route and handler source                                                                                     | All methods in OpenAPI |
| ------- | ------------------------------------------------------------------------------------------------------------ | ---------------------- |
| GET     | [`/api/v1/return-requests`](../../app/api/v1/return-requests/route.ts)                                       | Yes                    |
| POST    | [`/api/v1/return-requests/{requestId}/status`](../../app/api/v1/return-requests/[requestId]/status/route.ts) | Yes                    |

### returns

| Methods | Route and handler source                                                                   | All methods in OpenAPI |
| ------- | ------------------------------------------------------------------------------------------ | ---------------------- |
| GET     | [`/api/v1/returns/{returnId}`](../../app/api/v1/returns/[returnId]/route.ts)               | Yes                    |
| POST    | [`/api/v1/returns/{returnId}/refund`](../../app/api/v1/returns/[returnId]/refund/route.ts) | Yes                    |

### sales

| Methods            | Route and handler source                                                           | All methods in OpenAPI |
| ------------------ | ---------------------------------------------------------------------------------- | ---------------------- |
| GET, POST          | [`/api/v1/sales`](../../app/api/v1/sales/route.ts)                                 | Yes                    |
| GET, PATCH, DELETE | [`/api/v1/sales/{saleId}`](../../app/api/v1/sales/[saleId]/route.ts)               | Yes                    |
| POST               | [`/api/v1/sales/{saleId}/status`](../../app/api/v1/sales/[saleId]/status/route.ts) | Yes                    |

### settings

| Methods    | Route and handler source                                                                                                   | All methods in OpenAPI |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET, POST  | [`/api/v1/settings/backups`](../../app/api/v1/settings/backups/route.ts)                                                   | Yes                    |
| GET, POST  | [`/api/v1/settings/branches`](../../app/api/v1/settings/branches/route.ts)                                                 | Yes                    |
| GET, PATCH | [`/api/v1/settings/branches/{branchId}`](../../app/api/v1/settings/branches/[branchId]/route.ts)                           | Yes                    |
| PUT        | [`/api/v1/settings/branches/{branchId}/brands`](../../app/api/v1/settings/branches/[branchId]/brands/route.ts)             | Yes                    |
| GET, POST  | [`/api/v1/settings/brands`](../../app/api/v1/settings/brands/route.ts)                                                     | Yes                    |
| GET, PATCH | [`/api/v1/settings/brands/{brandId}`](../../app/api/v1/settings/brands/[brandId]/route.ts)                                 | Yes                    |
| GET, PATCH | [`/api/v1/settings/business`](../../app/api/v1/settings/business/route.ts)                                                 | Yes                    |
| GET        | [`/api/v1/settings/devices`](../../app/api/v1/settings/devices/route.ts)                                                   | Yes                    |
| GET        | [`/api/v1/settings/devices/{deviceId}`](../../app/api/v1/settings/devices/[deviceId]/route.ts)                             | Yes                    |
| PUT        | [`/api/v1/settings/devices/{deviceId}/assignment`](../../app/api/v1/settings/devices/[deviceId]/assignment/route.ts)       | Yes                    |
| POST       | [`/api/v1/settings/devices/{deviceId}/revoke`](../../app/api/v1/settings/devices/[deviceId]/revoke/route.ts)               | Yes                    |
| GET, POST  | [`/api/v1/settings/inventory-locations`](../../app/api/v1/settings/inventory-locations/route.ts)                           | Yes                    |
| GET, PATCH | [`/api/v1/settings/inventory-locations/{locationId}`](../../app/api/v1/settings/inventory-locations/[locationId]/route.ts) | Yes                    |
| GET, POST  | [`/api/v1/settings/registers`](../../app/api/v1/settings/registers/route.ts)                                               | Yes                    |
| GET, PATCH | [`/api/v1/settings/registers/{registerId}`](../../app/api/v1/settings/registers/[registerId]/route.ts)                     | Yes                    |
| GET, PUT   | [`/api/v1/settings/returns`](../../app/api/v1/settings/returns/route.ts)                                                   | Yes                    |
| GET        | [`/api/v1/settings/setup`](../../app/api/v1/settings/setup/route.ts)                                                       | Yes                    |
| POST       | [`/api/v1/settings/setup/complete`](../../app/api/v1/settings/setup/complete/route.ts)                                     | Yes                    |
| POST       | [`/api/v1/settings/setup/steps`](../../app/api/v1/settings/setup/steps/route.ts)                                           | Yes                    |
| GET        | [`/api/v1/settings/storefront`](../../app/api/v1/settings/storefront/route.ts)                                             | Yes                    |
| GET, PUT   | [`/api/v1/settings/storefront/{brandId}`](../../app/api/v1/settings/storefront/[brandId]/route.ts)                         | Yes                    |
| GET, PUT   | [`/api/v1/settings/storefront/{brandId}/delivery`](../../app/api/v1/settings/storefront/[brandId]/delivery/route.ts)       | Yes                    |
| GET, POST  | [`/api/v1/settings/warehouses`](../../app/api/v1/settings/warehouses/route.ts)                                             | Yes                    |
| GET, PATCH | [`/api/v1/settings/warehouses/{warehouseId}`](../../app/api/v1/settings/warehouses/[warehouseId]/route.ts)                 | Yes                    |

### setup

| Methods   | Route and handler source                           | All methods in OpenAPI |
| --------- | -------------------------------------------------- | ---------------------- |
| GET, POST | [`/api/v1/setup`](../../app/api/v1/setup/route.ts) | Yes                    |

### staff

| Methods            | Route and handler source                                                                                                                         | All methods in OpenAPI |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| GET, POST          | [`/api/v1/staff`](../../app/api/v1/staff/route.ts)                                                                                               | Yes                    |
| GET, PATCH, DELETE | [`/api/v1/staff/{membershipId}`](../../app/api/v1/staff/[membershipId]/route.ts)                                                                 | Yes                    |
| PUT                | [`/api/v1/staff/{membershipId}/offline-pin`](../../app/api/v1/staff/[membershipId]/offline-pin/route.ts)                                         | Yes                    |
| DELETE             | [`/api/v1/staff/{membershipId}/override-password`](../../app/api/v1/staff/[membershipId]/override-password/route.ts)                             | Yes                    |
| PUT                | [`/api/v1/staff/{membershipId}/password`](../../app/api/v1/staff/[membershipId]/password/route.ts)                                               | Yes                    |
| PUT                | [`/api/v1/staff/{membershipId}/profile`](../../app/api/v1/staff/[membershipId]/profile/route.ts)                                                 | Yes                    |
| POST               | [`/api/v1/staff/{membershipId}/role-assignments`](../../app/api/v1/staff/[membershipId]/role-assignments/route.ts)                               | Yes                    |
| DELETE             | [`/api/v1/staff/{membershipId}/role-assignments/{assignmentId}`](../../app/api/v1/staff/[membershipId]/role-assignments/[assignmentId]/route.ts) | Yes                    |
| GET                | [`/api/v1/staff/assignable-roles`](../../app/api/v1/staff/assignable-roles/route.ts)                                                             | Yes                    |
| GET                | [`/api/v1/staff/assignable-scopes`](../../app/api/v1/staff/assignable-scopes/route.ts)                                                           | Yes                    |
| GET                | [`/api/v1/staff/eligible-identities`](../../app/api/v1/staff/eligible-identities/route.ts)                                                       | Yes                    |
| POST               | [`/api/v1/staff/without-login`](../../app/api/v1/staff/without-login/route.ts)                                                                   | Yes                    |

### storefront-content

| Methods  | Route and handler source                                                                                         | All methods in OpenAPI |
| -------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET, PUT | [`/api/v1/storefront-content`](../../app/api/v1/storefront-content/route.ts)                                     | Yes                    |
| POST     | [`/api/v1/storefront-content/hero-image-intent`](../../app/api/v1/storefront-content/hero-image-intent/route.ts) | Yes                    |

### storefront-site-text

| Methods  | Route and handler source                                                         | All methods in OpenAPI |
| -------- | -------------------------------------------------------------------------------- | ---------------------- |
| GET, PUT | [`/api/v1/storefront-site-text`](../../app/api/v1/storefront-site-text/route.ts) | Yes                    |

### storefront-translations

| Methods | Route and handler source                                                                                                               | All methods in OpenAPI |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET     | [`/api/v1/storefront-translations`](../../app/api/v1/storefront-translations/route.ts)                                                 | Yes                    |
| PUT     | [`/api/v1/storefront-translations/{entityType}/{entityId}`](../../app/api/v1/storefront-translations/[entityType]/[entityId]/route.ts) | Yes                    |

### storefront

| Methods | Route and handler source                                                                           | All methods in OpenAPI |
| ------- | -------------------------------------------------------------------------------------------------- | ---------------------- |
| GET     | [`/api/v1/storefront/best-sellers`](../../app/api/v1/storefront/best-sellers/route.ts)             | Yes                    |
| GET     | [`/api/v1/storefront/categories`](../../app/api/v1/storefront/categories/route.ts)                 | Yes                    |
| POST    | [`/api/v1/storefront/checkout`](../../app/api/v1/storefront/checkout/route.ts)                     | Yes                    |
| GET     | [`/api/v1/storefront/collections`](../../app/api/v1/storefront/collections/route.ts)               | Yes                    |
| GET     | [`/api/v1/storefront/collections/{slug}`](../../app/api/v1/storefront/collections/[slug]/route.ts) | Yes                    |
| GET     | [`/api/v1/storefront/content`](../../app/api/v1/storefront/content/route.ts)                       | Yes                    |
| GET     | [`/api/v1/storefront/delivery`](../../app/api/v1/storefront/delivery/route.ts)                     | Yes                    |
| POST    | [`/api/v1/storefront/orders/track`](../../app/api/v1/storefront/orders/track/route.ts)             | Yes                    |
| GET     | [`/api/v1/storefront/products`](../../app/api/v1/storefront/products/route.ts)                     | Yes                    |
| GET     | [`/api/v1/storefront/products/{slug}`](../../app/api/v1/storefront/products/[slug]/route.ts)       | Yes                    |
| POST    | [`/api/v1/storefront/quote`](../../app/api/v1/storefront/quote/route.ts)                           | Yes                    |
| POST    | [`/api/v1/storefront/return-requests`](../../app/api/v1/storefront/return-requests/route.ts)       | Yes                    |
| GET     | [`/api/v1/storefront/returns-policy`](../../app/api/v1/storefront/returns-policy/route.ts)         | Yes                    |
| GET     | [`/api/v1/storefront/site`](../../app/api/v1/storefront/site/route.ts)                             | Yes                    |
| GET     | [`/api/v1/storefront/site-text`](../../app/api/v1/storefront/site-text/route.ts)                   | Yes                    |
| POST    | [`/api/v1/storefront/subscribe`](../../app/api/v1/storefront/subscribe/route.ts)                   | Yes                    |
| GET     | [`/api/v1/storefront/translations`](../../app/api/v1/storefront/translations/route.ts)             | Yes                    |
| GET     | [`/api/v1/storefront/vendors`](../../app/api/v1/storefront/vendors/route.ts)                       | Yes                    |

### subscribers

| Methods | Route and handler source                                                                     | All methods in OpenAPI |
| ------- | -------------------------------------------------------------------------------------------- | ---------------------- |
| GET     | [`/api/v1/subscribers`](../../app/api/v1/subscribers/route.ts)                               | Yes                    |
| DELETE  | [`/api/v1/subscribers/{subscriberId}`](../../app/api/v1/subscribers/[subscriberId]/route.ts) | Yes                    |

### suppliers

| Methods       | Route and handler source                                                                                             | All methods in OpenAPI |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| GET, POST     | [`/api/v1/suppliers`](../../app/api/v1/suppliers/route.ts)                                                           | Yes                    |
| GET, PATCH    | [`/api/v1/suppliers/{supplierId}`](../../app/api/v1/suppliers/[supplierId]/route.ts)                                 | Yes                    |
| GET, POST     | [`/api/v1/suppliers/{supplierId}/payments`](../../app/api/v1/suppliers/[supplierId]/payments/route.ts)               | Yes                    |
| GET           | [`/api/v1/suppliers/{supplierId}/receipts`](../../app/api/v1/suppliers/[supplierId]/receipts/route.ts)               | Yes                    |
| GET           | [`/api/v1/suppliers/dues`](../../app/api/v1/suppliers/dues/route.ts)                                                 | Yes                    |
| GET, POST     | [`/api/v1/suppliers/purchases`](../../app/api/v1/suppliers/purchases/route.ts)                                       | Yes                    |
| GET           | [`/api/v1/suppliers/purchases/{purchaseId}/items`](../../app/api/v1/suppliers/purchases/[purchaseId]/items/route.ts) | Yes                    |
| GET, POST     | [`/api/v1/suppliers/reminders`](../../app/api/v1/suppliers/reminders/route.ts)                                       | Yes                    |
| PATCH, DELETE | [`/api/v1/suppliers/reminders/{reminderId}`](../../app/api/v1/suppliers/reminders/[reminderId]/route.ts)             | Yes                    |

### variants

| Methods | Route and handler source                                                                     | All methods in OpenAPI |
| ------- | -------------------------------------------------------------------------------------------- | ---------------------- |
| PUT     | [`/api/v1/variants/{variantId}/cost`](../../app/api/v1/variants/[variantId]/cost/route.ts)   | Yes                    |
| PUT     | [`/api/v1/variants/{variantId}/price`](../../app/api/v1/variants/[variantId]/price/route.ts) | Yes                    |

### vendors

| Methods   | Route and handler source                                                                   | All methods in OpenAPI |
| --------- | ------------------------------------------------------------------------------------------ | ---------------------- |
| GET, POST | [`/api/v1/vendors`](../../app/api/v1/vendors/route.ts)                                     | Yes                    |
| PATCH     | [`/api/v1/vendors/{vendorId}`](../../app/api/v1/vendors/[vendorId]/route.ts)               | Yes                    |
| POST      | [`/api/v1/vendors/{vendorId}/status`](../../app/api/v1/vendors/[vendorId]/status/route.ts) | Yes                    |
