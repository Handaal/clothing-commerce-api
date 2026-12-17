import {
  CashShiftSchema,
  CashShiftReportResponseSchema,
  CurrentCashShiftResponseSchema,
  AdvanceStaffListResponseSchema,
  OpenCashShiftRequestSchema,
  CloseCashShiftRequestSchema,
  RecordCashMovementRequestSchema,
} from "../contracts/pos-cash-shifts";
import {
  PosApprovalRequestSchema,
  PosApprovalResponseSchema,
  PosApproverListResponseSchema,
} from "../contracts/pos-approvals";
import { AddPosLoginRequestSchema } from "../contracts/pos";
import {
  ActivityReportResponseSchema,
  ExpenseListResponseSchema,
  RecordExpenseRequestSchema,
  ExpenseSchema,
  VoidExpenseResponseSchema,
  RefuseDeliveryRequestSchema,
  SetOrderShipmentRequestSchema,
  ReceiveManyRequestSchema,
  ReceiveManyResponseSchema,
  UnstockedVariantsResponseSchema,
  ProductDetailListResponseSchema,
} from "../contracts/management/shop-operations";
import { BackupPhotoListSchema, BackupStatusSchema } from "../contracts/management/settings";
import {
  ClockOutAllRequestSchema,
  ClockOutAllResponseSchema,
} from "../contracts/management/attendance";
import {
  AccountDoneSchema,
  AccountLoginRequestSchema,
  AccountLoginResponseSchema,
  AccountRecoverRequestSchema,
  ChangePasswordRequestSchema,
  CreateRecoveryCodeRequestSchema,
  OwnerRescueCodeRequestSchema,
  OwnerRescueCodeSchema,
  OwnerRescueRequestSchema,
  PinRecoverRequestSchema,
  RecoveryCodeSchema,
  SetMemberPasswordRequestSchema,
  SignInPinResetRequestSchema,
} from "../contracts/accounts";
import {
  InstallationSetupSchema,
  CreateBusinessRequestSchema,
  CreateBusinessResponseSchema,
} from "../contracts/management/onboarding";
import { ActivateLicenseRequestSchema, LicenseStatusSchema } from "../contracts/licensing";
import {
  PushDeviceResponseSchema,
  RegisterPushDeviceRequestSchema,
  UnregisterPushDeviceRequestSchema,
} from "../contracts/management/push-devices";
import {
  ShopSetupSchema,
  SaveShopSetupStepRequestSchema,
  CompleteShopSetupRequestSchema,
} from "../contracts/management/shop-setup";
import {
  SupplierSchema,
  SupplierSummarySchema,
  CreateSupplierRequestSchema,
  UpdateSupplierRequestSchema,
  SupplierListResponseSchema,
  SupplierReceiptSchema,
  SupplierReceiptsResponseSchema,
  RecordSupplierPurchaseRequestSchema,
  SupplierPurchaseSchema,
  SupplierPurchasesResponseSchema,
  SupplierPurchaseItemsResponseSchema,
  RecordSupplierPaymentRequestSchema,
  SupplierPaymentSchema,
  SupplierPaymentsResponseSchema,
  SupplierDuesResponseSchema,
  CreateSupplierReminderRequestSchema,
  UpdateSupplierReminderRequestSchema,
  SupplierReminderSchema,
  SupplierRemindersResponseSchema,
  DeleteSupplierReminderResponseSchema,
} from "../contracts/management/suppliers";
import {
  StaffSummarySchema,
  StaffDetailSchema,
  StaffListResponseSchema,
  EligibleIdentitySchema,
  EligibleIdentitiesResponseSchema,
  AssignableStaffRoleSchema,
  AssignableStaffRolesResponseSchema,
  AssignableStaffScopeTargetSchema,
  AssignableStaffScopeSchema,
  AssignableStaffScopesResponseSchema,
  CreateStaffRequestSchema,
  CreateStaffWithoutLoginRequestSchema,
  UpdateStaffStatusRequestSchema,
  UpdateStaffProfileRequestSchema,
  DeleteStaffRequestSchema,
  DeleteStaffResponseSchema,
  AssignStaffRoleRequestSchema,
  UnassignStaffRoleRequestSchema,
} from "../contracts/management/staff";
import {
  PayrollCycleSettingsSchema,
  PayrollDueSchema,
  MarkPayrollPaidRequestSchema,
} from "../contracts/management/payroll-cycle";
import {
  CreateReturnRequestSchema,
  SettleRefundRequestSchema,
  ReturnDetailResponseSchema,
  ReturnEligibilityResponseSchema,
  ReturnHistoryResponseSchema,
} from "../contracts/management/returns";
import { CheckoutRequestSchema, CheckoutResultSchema } from "../contracts/storefront/checkout";
import { StorefrontQuoteRequestSchema } from "../contracts/storefront/quote";
import { PosQuoteRequestSchema } from "../contracts/pos";
import { PricingBreakdownSchema } from "../contracts/common/promotion-pricing";
import {
  PromotionDetailSchema,
  PromotionListResponseSchema,
  CreatePromotionRequestSchema,
  UpdatePromotionRequestSchema,
  DeletePromotionResponseSchema,
  SetPromotionStatusRequestSchema,
  CreatePromotionCodeRequestSchema,
  SetPromotionCodeStatusRequestSchema,
  OfflineVoucherExceptionListResponseSchema,
  PromotionChannelPoliciesResponseSchema,
  UpsertPromotionChannelPolicyRequestSchema,
  UpsertPromotionCodeChannelLimitRequestSchema,
} from "../contracts/management/promotions";
import {
  ReportSummaryResponseSchema,
  SalesReportResponseSchema,
  ProductsReportResponseSchema,
  InventoryReportResponseSchema,
  ReturnsReportResponseSchema,
  PromotionsReportResponseSchema,
  SuppliersReportResponseSchema,
  ProfitabilityReportResponseSchema,
  ReportInsightsResponseSchema,
  DailySalesReportResponseSchema,
  ProductLifecycleListResponseSchema,
  ProductLifecycleResponseSchema,
} from "../contracts/management/reporting";
import { z } from "zod";

import packageMetadata from "../../package.json";
import {
  AdjustInventoryRequestSchema,
  AdjustInventoryResponseSchema,
  AllocateInventoryChannelsRequestSchema,
  AllocateInventoryChannelsResponseSchema,
  InitializeInventoryChannelsRequestSchema,
  InitializeInventoryChannelsResponseSchema,
  InventoryChannelStateResponseSchema,
  ApiErrorSchema,
  HealthResponseSchema,
  InventoryBalanceSchema,
  InventoryListResponseSchema,
  MeContextResponseSchema,
  MeTenantSchema,
  OrderDetailResponseSchema,
  FulfillOrderRequestSchema,
  CancelOrderRequestSchema,
  CollectOrderPaymentRequestSchema,
  ConfirmOrderRequestSchema,
  OrderListResponseSchema,
  OrderSummarySchema,
  PageInfoSchema,
  ProductDetailResponseSchema,
  ProductListResponseSchema,
  ProductSummarySchema,
  PosContextResponseSchema,
  PosAvailabilityResponseSchema,
  ListPosSyncConflictsResponseSchema,
  CreatePosSaleRequestSchema,
  CreatePosSaleResponseSchema,
  EnrollPosDeviceRequestSchema,
  PosDeviceResponseSchema,
  RotatePosDeviceCredentialRequestSchema,
  RevokePosDeviceRequestSchema,
  OfflineBootstrapRequestSchema,
  OfflineBootstrapResponseSchema,
  IngestOfflineSaleRequestSchema,
  IngestOfflineCustomerRequestSchema,
  IngestOfflineCustomerResponseSchema,
  IngestOfflineSaleHoldRequestSchema,
  IngestOfflineSaleHoldResponseSchema,
  SetPosOverridePasswordRequestSchema,
  PosOverridePasswordResponseSchema,
  EnrollOfflinePinRequestSchema,
  EnrollOfflinePinResponseSchema,
  RevokeOfflinePinEnrollmentsRequestSchema,
  RevokeOfflinePinEnrollmentsResponseSchema,
  IngestOfflineSaleResponseSchema,
  IngestOfflineCustomerPaymentRequestSchema,
  IngestOfflineCustomerPaymentResponseSchema,
  IngestOfflineAttendanceRequestSchema,
  IngestOfflineAttendanceResponseSchema,
  IngestOfflineIntentRequestSchema,
  IngestOfflineIntentResponseSchema,
  IssueOfflineReturnGrantRequestSchema,
  OfflineReturnGrantResponseSchema,
  IngestOfflineReturnRequestSchema,
  IngestOfflineReturnResponseSchema,
  SetStaffOfflinePinRequestSchema,
  SetStaffOfflinePinResponseSchema,
  ReceiveInventoryRequestSchema,
  ReceiveInventoryResponseSchema,
  TransferInventoryRequestSchema,
  TransferInventoryResponseSchema,
  CreateProductRequestSchema,
  UpdateProductRequestSchema,
  SetProductStatusRequestSchema,
  ProductWriteResponseSchema,
  ProductUpdatedResponseSchema,
  PublishProductResponseSchema,
  UnpublishProductResponseSchema,
  CreateVariantRequestSchema,
  SetVariantOptionsRequestSchema,
  SetVariantOptionsResponseSchema,
  UpdateOptionValuesRequestSchema,
  UpdateOptionValuesResponseSchema,
  CategoryListResponseSchema,
  CreateCategoryRequestSchema,
  UpdateCategoryRequestSchema,
  SetCategoryStatusRequestSchema,
  CategoryWriteResponseSchema,
  CategoryUpdatedResponseSchema,
  SetProductCategoriesRequestSchema,
  SetProductCategoriesResponseSchema,
  PublicCategoryListResponseSchema,
  SetCategorySizeGuideRequestSchema,
  SetCategorySizeGuideResponseSchema,
  VendorListResponseSchema,
  CreateVendorRequestSchema,
  UpdateVendorRequestSchema,
  SetVendorStatusRequestSchema,
  VendorWriteResponseSchema,
  VendorUpdatedResponseSchema,
  SetProductVendorRequestSchema,
  SetProductVendorResponseSchema,
  PublicVendorListResponseSchema,
  PublicBestSellersResponseSchema,
  StorefrontSubscribeRequestSchema,
  StorefrontSubscribeResponseSchema,
  SubscriberListResponseSchema,
  RemoveSubscriberResponseSchema,
  StorefrontTrackOrderRequestSchema,
  StorefrontTrackedOrderSchema,
  StorefrontReturnPolicySchema,
  StorefrontSiteSchema,
  StorefrontReturnRequestSchema,
  StorefrontReturnRequestResponseSchema,
  ReturnRequestSchema,
  ReturnRequestListResponseSchema,
  UpdateReturnRequestStatusSchema,
  CreateVariantResponseSchema,
  SetVariantPriceRequestSchema,
  SetVariantPriceResponseSchema,
  SetVariantCostRequestSchema,
  SetVariantCostResponseSchema,
  CreateMediaUploadIntentRequestSchema,
  MediaUploadIntentResponseSchema,
  RegisterProductMediaRequestSchema,
  RegisterProductMediaResponseSchema,
  ArchiveProductMediaResponseSchema,
  PublicProductListResponseSchema,
  PublicProductDetailResponseSchema,
  CollectionListResponseSchema,
  CollectionDetailResponseSchema,
  CreateCollectionRequestSchema,
  UpdateCollectionRequestSchema,
  SetCollectionStatusRequestSchema,
  SetCollectionProductsRequestSchema,
  CollectionWriteResponseSchema,
  CollectionUpdatedResponseSchema,
  SetCollectionProductsResponseSchema,
  PublicCollectionListResponseSchema,
  PublicCollectionDetailResponseSchema,
} from "../contracts";
import {
  BusinessSettingsSchema,
  UpdateBusinessRequestSchema,
  BrandSchema,
  CreateBrandRequestSchema,
  UpdateBrandRequestSchema,
  BrandListResponseSchema,
  BranchSchema,
  CreateBranchRequestSchema,
  UpdateBranchRequestSchema,
  SetBranchBrandsRequestSchema,
  BranchListResponseSchema,
  WarehouseSchema,
  CreateWarehouseRequestSchema,
  UpdateWarehouseRequestSchema,
  WarehouseListResponseSchema,
  InventoryLocationSchema,
  CreateInventoryLocationRequestSchema,
  UpdateInventoryLocationRequestSchema,
  InventoryLocationListResponseSchema,
  RegisterSchema,
  CreateRegisterRequestSchema,
  UpdateRegisterRequestSchema,
  RegisterListResponseSchema,
  StorefrontSettingsSchema,
  UpsertStorefrontSettingsRequestSchema,
  StorefrontSettingsListResponseSchema,
  ReturnSettingsSchema,
  UpdateReturnSettingsRequestSchema,
  DeviceSchema,
  DeviceListResponseSchema,
  RevokeDeviceRequestSchema,
  AssignDeviceRequestSchema,
} from "../contracts/management/settings";
import {
  PublicDeliveryOptionsSchema,
  StorefrontDeliverySettingsSchema,
  UpdateStorefrontDeliveryRequestSchema,
} from "../contracts/storefront/delivery";

import {
  SaleSchema,
  SaleListResponseSchema,
  CreateSaleRequestSchema,
  UpdateSaleRequestSchema,
  SetSaleStatusRequestSchema,
  DeleteSaleResponseSchema,
} from "../contracts/management/sales";
import {
  StorefrontContentSchema,
  UpdateStorefrontContentRequestSchema,
  CreateStorefrontHeroImageIntentRequestSchema,
  StorefrontHeroImageIntentSchema,
} from "../contracts/management/storefront-content";
import {
  CatalogImageIntentSchema,
  CreateCatalogImageIntentRequestSchema,
  ProductMediaListResponseSchema,
  ReorderProductMediaRequestSchema,
  ReorderProductMediaResponseSchema,
  SetCatalogImageRequestSchema,
  SetCategoryImageResponseSchema,
  SetCollectionImageResponseSchema,
  UpdateProductMediaRequestSchema,
  UpdateProductMediaResponseSchema,
} from "../contracts/management/catalog-images";
import { PublicStorefrontContentSchema } from "../contracts/storefront/content";
import {
  PublicStorefrontSiteTextSchema,
  StorefrontSiteTextSchema,
  UpdateStorefrontSiteTextRequestSchema,
} from "../contracts/storefront/site-text";
import {
  PublicStorefrontTranslationsSchema,
  StorefrontTranslationListResponseSchema,
  UpdateStorefrontTranslationRequestSchema,
  UpdateStorefrontTranslationResponseSchema,
} from "../contracts/storefront/translations";

function jsonSchema(schema: z.ZodTypeAny) {
  return z.toJSONSchema(schema, { target: "draft-7" });
}

/** A JSON command that carries a credential; bodies above 16 KiB are refused with 413. */
function credentialOperation(
  operationId: string,
  tag: string,
  description: string,
  requestRef: string | null,
  responseRef: string,
  options: { parameters?: unknown[]; security?: typeof accountSecurity; statuses: number[] },
) {
  return {
    operationId,
    tags: [tag],
    summary: operationId,
    description,
    security: options.security ?? [],
    ...(options.parameters ? { parameters: options.parameters } : {}),
    ...(requestRef
      ? {
          requestBody: jsonRequestBody(
            "Maximum 16 KiB. Secrets are never echoed or logged.",
            `#/components/schemas/${requestRef}`,
          ),
        }
      : {}),
    responses: {
      "200": jsonResponse("Success", `#/components/schemas/${responseRef}`),
      ...errorResponses(...options.statuses),
    },
  };
}

const accountSecurity = [{ accountToken: [] as string[] }];

const tenantHeaderParameter = { $ref: "#/components/parameters/TenantIdHeader" };

const idempotencyKeyHeaderParameter = { $ref: "#/components/parameters/IdempotencyKeyHeader" };

function errorResponses(...statuses: number[]) {
  const responses: Record<string, { $ref: string }> = {};
  for (const status of statuses) {
    responses[String(status)] = { $ref: `#/components/responses/Error${status}` };
  }
  return responses;
}

function limitParameter() {
  return {
    name: "limit",
    in: "query",
    required: false,
    description: "Maximum items per page (1-100, default 25).",
    schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  };
}

function cursorParameter() {
  return {
    name: "cursor",
    in: "query",
    required: false,
    description: "Opaque forward-pagination cursor from a previous page's nextCursor.",
    schema: { type: "string" },
  };
}

function uuidQueryParameter(name: string, description: string) {
  return {
    name,
    in: "query",
    required: false,
    description,
    schema: { type: "string", format: "uuid" },
  };
}

function calendarDateParameter(name: string, required: boolean) {
  return {
    name,
    in: "query",
    required,
    description:
      "Inclusive tenant-local calendar date (YYYY-MM-DD); resolved to a UTC range via the tenant timezone.",
    schema: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
  };
}

function enumQueryParameter(
  name: string,
  values: string[],
  defaultValue: string | undefined,
  description: string,
) {
  return {
    name,
    in: "query",
    required: false,
    description,
    schema: {
      type: "string",
      enum: values,
      ...(defaultValue !== undefined ? { default: defaultValue } : {}),
    },
  };
}

function reportLimitParameter() {
  return {
    name: "limit",
    in: "query",
    required: false,
    description: "Maximum items per page (1-200, default 50).",
    schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
  };
}

function reportGet(
  operationId: string,
  description: string,
  parameters: unknown[],
  schemaRef: string,
) {
  return {
    get: {
      operationId,
      tags: ["reports"],
      summary: operationId,
      description,
      security: accountSecurity,
      parameters: [tenantHeaderParameter, ...parameters],
      responses: {
        "200": jsonResponse("Success", schemaRef),
        ...errorResponses(400, 401, 403, 404),
      },
    },
  };
}

function jsonResponse(description: string, schemaRef: string) {
  return {
    description,
    content: { "application/json": { schema: { $ref: schemaRef } } },
  };
}

function jsonRequestBody(description: string, schemaRef: string) {
  return {
    required: true,
    description,
    content: { "application/json": { schema: { $ref: schemaRef } } },
  };
}

function settingsPathParameter(name: string) {
  return { name, in: "path", required: true, schema: { type: "string", format: "uuid" } };
}

function lifecycleStatusParameter() {
  return enumQueryParameter(
    "status",
    ["active", "inactive", "archived"],
    undefined,
    "Filter by lifecycle status.",
  );
}

/** A settings read operation (requires a tenant-wide settings.read grant). */
function settingsRead(operationId: string, schemaRef: string, parameters: unknown[] = []) {
  return {
    operationId,
    tags: ["settings"],
    summary: operationId,
    description: "Requires a tenant-wide settings.read grant.",
    security: accountSecurity,
    parameters: [tenantHeaderParameter, ...parameters],
    responses: {
      "200": jsonResponse("Success", schemaRef),
      ...errorResponses(400, 401, 403, 404, 422, 500),
    },
  };
}

/** A settings mutation (requires a tenant-wide settings.manage grant and an Idempotency-Key). */
function settingsWrite(
  operationId: string,
  responseRef: string,
  requestRef: string,
  parameters: unknown[] = [],
  description = "Requires a tenant-wide settings.manage grant and Idempotency-Key. Exact replay returns the original response; changed intent conflicts.",
) {
  return {
    operationId,
    tags: ["settings"],
    summary: operationId,
    description,
    security: accountSecurity,
    parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter, ...parameters],
    requestBody: jsonRequestBody("Settings mutation payload", requestRef),
    responses: {
      "200": jsonResponse("Success", responseRef),
      ...errorResponses(400, 401, 403, 404, 409, 422, 500),
    },
  };
}

function supplierRead(operationId: string, responseRef: string, parameters: unknown[] = []) {
  return {
    operationId,
    tags: ["suppliers"],
    summary: operationId,
    description: "Requires a tenant-wide suppliers.read grant.",
    security: accountSecurity,
    parameters: [tenantHeaderParameter, ...parameters],
    responses: {
      "200": jsonResponse("Success", responseRef),
      ...errorResponses(400, 401, 403, 404, 409, 422, 500),
    },
  };
}

function supplierWrite(
  operationId: string,
  requestRef: string,
  responseRef: string,
  parameters: unknown[] = [],
) {
  return {
    operationId,
    tags: ["suppliers"],
    summary: operationId,
    description:
      "Requires a tenant-wide suppliers.manage grant and Idempotency-Key. Exact replay returns the original response; changed intent conflicts.",
    security: accountSecurity,
    parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter, ...parameters],
    requestBody: jsonRequestBody("Supplier money mutation payload.", requestRef),
    responses: {
      "200": jsonResponse("Success", responseRef),
      ...errorResponses(400, 401, 403, 404, 409, 422, 500),
    },
  };
}

export function generateOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Clothing Commerce API",
      version: packageMetadata.version,
    },
    tags: [
      { name: "me", description: "Identity bootstrap and permission context." },
      { name: "catalog", description: "Read-only product catalog." },
      {
        name: "catalog-management",
        description:
          "Authenticated catalog authoring and Storefront publication: products, variants, prices, " +
          "media, and publish/unpublish.",
      },
      {
        name: "storefront",
        description: "Public, unauthenticated Storefront catalog: published products only.",
      },
      {
        name: "inventory",
        description:
          "Inventory balances (read) and management write operations: receive, adjust, transfer.",
      },
      {
        name: "suppliers",
        description: "Tenant-owned supplier management and canonical receiving history.",
      },
      {
        name: "staff",
        description:
          "Tenant staff (membership) management: list/detail, lifecycle, and role/scope assignment " +
          "over the existing identity + RBAC model. Not an HR/payroll domain.",
      },
      { name: "orders", description: "Read-only orders and fulfillment progress." },
      { name: "pos", description: "Authorized register context and atomic POS checkout." },
      {
        name: "promotions",
        description:
          "Tenant-owned promotion and code management, and non-consuming pricing quotes. " +
          "Money is server-authoritative; one promotion per order (best eligible saving).",
      },
      {
        name: "reports",
        description:
          "Read-only, tenant-wide operational reporting (reports.read). Monetary results are grouped " +
          "by currency and never combined; sales KPIs cover placed Orders and are not rewritten by " +
          "later cancellations/returns.",
      },
      {
        name: "settings",
        description:
          "Tenant-wide operational settings (settings.read / settings.manage): business profile, " +
          "brands, branches, warehouses, inventory locations, registers, storefront checkout, return " +
          "policy, and device governance. Codes/parents are immutable after creation; currencies lock " +
          "once commercial history exists; deletion is lifecycle-only.",
      },
    ],
    paths: {
      "/api/v1/settings/setup": {
        get: {
          operationId: "getShopSetup",
          tags: ["settings"],
          summary: "Read saved shop setup and actual POS readiness.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          description:
            "Requires tenant-wide settings.read/manage, staff.read/manage, catalog.read and inventory.read. Includes no PIN, verifier, device key or token material.",
          responses: {
            "200": jsonResponse(
              "Saved setup choices and server-checked readiness.",
              "#/components/schemas/ShopSetup",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/settings/setup/steps": {
        post: {
          operationId: "saveShopSetupStep",
          tags: ["settings"],
          summary: "Save an operational setup step atomically.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          description:
            "Same setup grants as getShopSetup. Reuses canonical settings mutation rules; exact replay cannot create duplicate resources.",
          requestBody: jsonRequestBody(
            "Setup step details.",
            "#/components/schemas/SaveShopSetupStepRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Refreshed actual setup readiness.",
              "#/components/schemas/ShopSetup",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 413, 422, 500),
          },
        },
      },
      "/api/v1/settings/setup/complete": {
        post: {
          operationId: "completeShopSetup",
          tags: ["settings"],
          summary: "Complete setup after checking all required resources and account access.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Empty completion command.",
            "#/components/schemas/CompleteShopSetupRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Completed setup or current readiness on replay.",
              "#/components/schemas/ShopSetup",
            ),
            ...errorResponses(400, 401, 403, 409, 500),
          },
        },
      },
      "/api/v1/settings/business": {
        get: settingsRead("getBusinessSettings", "#/components/schemas/BusinessSettings"),
        patch: settingsWrite(
          "updateBusinessSettings",
          "#/components/schemas/BusinessSettings",
          "#/components/schemas/UpdateBusinessRequest",
          [],
          "Requires settings.manage and Idempotency-Key. slug/status are read-only; defaultCurrency is rejected once the tenant has any order (same value is a no-op). lowStockThreshold (1-1000, default 5) is the tenant-wide running-low threshold used by inventory screens and the insights report.",
        ),
      },
      "/api/v1/settings/brands": {
        get: settingsRead("listBrands", "#/components/schemas/BrandListResponse", [
          lifecycleStatusParameter(),
          limitParameter(),
          cursorParameter(),
        ]),
        post: settingsWrite(
          "createBrand",
          "#/components/schemas/Brand",
          "#/components/schemas/CreateBrandRequest",
        ),
      },
      "/api/v1/settings/brands/{brandId}": {
        get: settingsRead("getBrand", "#/components/schemas/Brand", [
          settingsPathParameter("brandId"),
        ]),
        patch: settingsWrite(
          "updateBrand",
          "#/components/schemas/Brand",
          "#/components/schemas/UpdateBrandRequest",
          [settingsPathParameter("brandId")],
          "Requires settings.manage and Idempotency-Key. code is immutable; status active/inactive/archived drives lifecycle. No DELETE exists.",
        ),
      },
      "/api/v1/settings/branches": {
        get: settingsRead("listBranches", "#/components/schemas/BranchListResponse", [
          lifecycleStatusParameter(),
          limitParameter(),
          cursorParameter(),
        ]),
        post: settingsWrite(
          "createBranch",
          "#/components/schemas/Branch",
          "#/components/schemas/CreateBranchRequest",
        ),
      },
      "/api/v1/settings/branches/{branchId}": {
        get: settingsRead("getBranch", "#/components/schemas/Branch", [
          settingsPathParameter("branchId"),
        ]),
        patch: settingsWrite(
          "updateBranch",
          "#/components/schemas/Branch",
          "#/components/schemas/UpdateBranchRequest",
          [settingsPathParameter("branchId")],
          "Requires settings.manage and Idempotency-Key. code is immutable; defaultInventoryLocationId must belong to this branch. No DELETE exists.",
        ),
      },
      "/api/v1/settings/branches/{branchId}/brands": {
        put: settingsWrite(
          "setBranchBrands",
          "#/components/schemas/Branch",
          "#/components/schemas/SetBranchBrandsRequest",
          [settingsPathParameter("branchId")],
          "Requires settings.manage and Idempotency-Key. Replaces the branch's brand operating-eligibility set. Never models brand ownership of a branch.",
        ),
      },
      "/api/v1/settings/warehouses": {
        get: settingsRead("listWarehouses", "#/components/schemas/WarehouseListResponse", [
          lifecycleStatusParameter(),
          limitParameter(),
          cursorParameter(),
        ]),
        post: settingsWrite(
          "createWarehouse",
          "#/components/schemas/Warehouse",
          "#/components/schemas/CreateWarehouseRequest",
        ),
      },
      "/api/v1/settings/warehouses/{warehouseId}": {
        get: settingsRead("getWarehouse", "#/components/schemas/Warehouse", [
          settingsPathParameter("warehouseId"),
        ]),
        patch: settingsWrite(
          "updateWarehouse",
          "#/components/schemas/Warehouse",
          "#/components/schemas/UpdateWarehouseRequest",
          [settingsPathParameter("warehouseId")],
          "Requires settings.manage and Idempotency-Key. code is immutable. No DELETE exists.",
        ),
      },
      "/api/v1/settings/inventory-locations": {
        get: settingsRead(
          "listInventoryLocations",
          "#/components/schemas/InventoryLocationListResponse",
          [
            lifecycleStatusParameter(),
            uuidQueryParameter("branchId", "Filter to a parent branch."),
            uuidQueryParameter("warehouseId", "Filter to a parent warehouse."),
            limitParameter(),
            cursorParameter(),
          ],
        ),
        post: settingsWrite(
          "createInventoryLocation",
          "#/components/schemas/InventoryLocation",
          "#/components/schemas/CreateInventoryLocationRequest",
          [],
          "Requires settings.manage and Idempotency-Key. Exactly one parent (branchId XOR warehouseId).",
        ),
      },
      "/api/v1/settings/inventory-locations/{locationId}": {
        get: settingsRead("getInventoryLocation", "#/components/schemas/InventoryLocation", [
          settingsPathParameter("locationId"),
        ]),
        patch: settingsWrite(
          "updateInventoryLocation",
          "#/components/schemas/InventoryLocation",
          "#/components/schemas/UpdateInventoryLocationRequest",
          [settingsPathParameter("locationId")],
          "Requires settings.manage and Idempotency-Key. Parent, locationType and code are immutable (never re-parented). No DELETE exists.",
        ),
      },
      "/api/v1/settings/registers": {
        get: settingsRead("listRegisters", "#/components/schemas/RegisterListResponse", [
          lifecycleStatusParameter(),
          uuidQueryParameter("branchId", "Filter to a branch."),
          limitParameter(),
          cursorParameter(),
        ]),
        post: settingsWrite(
          "createRegister",
          "#/components/schemas/Register",
          "#/components/schemas/CreateRegisterRequest",
        ),
      },
      "/api/v1/settings/registers/{registerId}": {
        get: settingsRead("getRegister", "#/components/schemas/Register", [
          settingsPathParameter("registerId"),
        ]),
        patch: settingsWrite(
          "updateRegister",
          "#/components/schemas/Register",
          "#/components/schemas/UpdateRegisterRequest",
          [settingsPathParameter("registerId")],
          "Requires settings.manage and Idempotency-Key. branchId and code are immutable; sellingCurrency is rejected once the register has a sale; a same-branch default location is enforced. No DELETE exists.",
        ),
      },
      "/api/v1/settings/storefront": {
        get: settingsRead(
          "listStorefrontSettings",
          "#/components/schemas/StorefrontSettingsListResponse",
        ),
      },
      "/api/v1/settings/storefront/{brandId}": {
        get: settingsRead("getStorefrontSettings", "#/components/schemas/StorefrontSettings", [
          settingsPathParameter("brandId"),
        ]),
        put: settingsWrite(
          "upsertStorefrontSettings",
          "#/components/schemas/StorefrontSettings",
          "#/components/schemas/UpsertStorefrontSettingsRequest",
          [settingsPathParameter("brandId")],
          "Requires settings.manage and Idempotency-Key. currency is rejected once the brand has an online order (same value is a no-op).",
        ),
      },
      "/api/v1/settings/storefront/{brandId}/delivery": {
        get: settingsRead(
          "getStorefrontDeliverySettings",
          "#/components/schemas/StorefrontDeliverySettings",
          [settingsPathParameter("brandId")],
        ),
        put: settingsWrite(
          "updateStorefrontDeliverySettings",
          "#/components/schemas/StorefrontDeliverySettings",
          "#/components/schemas/UpdateStorefrontDeliveryRequest",
          [settingsPathParameter("brandId")],
          "Requires settings.manage and Idempotency-Key. Replaces the brand's delivery zones (codes stored upper-case) and the free-delivery threshold. With at least one active zone, online checkout requires delivery.zoneCode and charges that zone's fee; orders keep their own zone snapshot.",
        ),
      },
      "/api/v1/settings/returns": {
        get: settingsRead("getReturnSettings", "#/components/schemas/ReturnSettings"),
        put: settingsWrite(
          "updateReturnSettings",
          "#/components/schemas/ReturnSettings",
          "#/components/schemas/UpdateReturnSettingsRequest",
          [],
          "Requires settings.manage and Idempotency-Key. Hard integrity ceilings are enforced by the database; editing never rewrites existing return policy snapshots.",
        ),
      },
      "/api/v1/settings/devices": {
        get: settingsRead("listDevices", "#/components/schemas/DeviceListResponse", [
          enumQueryParameter(
            "status",
            ["enrolled", "active", "revoked"],
            undefined,
            "Filter by device status.",
          ),
          limitParameter(),
          cursorParameter(),
        ]),
      },
      "/api/v1/settings/devices/{deviceId}": {
        get: settingsRead("getDevice", "#/components/schemas/Device", [
          settingsPathParameter("deviceId"),
        ]),
      },
      "/api/v1/settings/devices/{deviceId}/revoke": {
        post: settingsWrite(
          "revokeDevice",
          "#/components/schemas/Device",
          "#/components/schemas/RevokeDeviceRequest",
          [settingsPathParameter("deviceId")],
          "Requires settings.manage and Idempotency-Key. Ends any current assignment and marks the device revoked. Never exposes or rotates key material.",
        ),
      },
      "/api/v1/settings/devices/{deviceId}/assignment": {
        put: settingsWrite(
          "assignDevice",
          "#/components/schemas/Device",
          "#/components/schemas/AssignDeviceRequest",
          [settingsPathParameter("deviceId")],
          "Requires settings.manage and Idempotency-Key. Assigns/reassigns the device to a Register via the append-only interval model, preserving history and keeping one current assignment per side.",
        ),
      },
      "/api/v1/storefront/quote": {
        post: {
          operationId: "quoteCheckout",
          summary: "Non-consuming Storefront pricing quote with the best-eligible promotion.",
          description:
            "Public configured tenant/brand context. Evaluates one automatic promotion and one optional entered code and returns the server-authoritative gross/discount/net breakdown. Never creates a Customer or Order, reserves stock, or consumes a redemption.",
          tags: ["promotions"],
          security: [],
          parameters: [],
          requestBody: jsonRequestBody(
            "Basket lines and optional promotion code",
            "#/components/schemas/StorefrontQuoteRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Server-authoritative pricing breakdown",
              "#/components/schemas/PricingBreakdown",
            ),
            ...errorResponses(400, 422, 500),
          },
        },
      },
      "/api/v1/pos/quote": {
        post: {
          operationId: "posQuote",
          summary: "Non-consuming connected-POS pricing quote.",
          description:
            "Resolves the register selling context and evaluates the best-eligible promotion over the same engine as the sale. Never consumes a redemption. No Idempotency-Key (no durable state change).",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "Register, basket lines and optional promotion code",
            "#/components/schemas/PosQuoteRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Server-authoritative pricing breakdown",
              "#/components/schemas/PricingBreakdown",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions": {
        get: {
          operationId: "listPromotions",
          summary: "listPromotions",
          description: "Requires a tenant-wide promotions.read grant.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/PromotionListResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        post: {
          operationId: "createPromotion",
          summary: "createPromotion",
          description:
            "Requires a tenant-wide promotions.manage grant and Idempotency-Key. Exact replay returns the original promotion.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Promotion configuration (optionally with targets and codes)",
            "#/components/schemas/CreatePromotionRequest",
          ),
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/{promotionId}": {
        get: {
          operationId: "getPromotion",
          summary: "getPromotion",
          description: "Requires a tenant-wide promotions.read grant.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        patch: {
          operationId: "updatePromotion",
          summary: "updatePromotion",
          description:
            "Requires a tenant-wide promotions.manage grant and Idempotency-Key. Every setting is editable, including after redemption; past orders keep the discount they were granted. Sending targets replaces the selection.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Editable fields",
            "#/components/schemas/UpdatePromotionRequest",
          ),
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        delete: {
          operationId: "deletePromotion",
          summary: "deletePromotion",
          description:
            "Requires a tenant-wide promotions.manage grant. A never-used promotion is deleted with its codes and targets; one with sale-time history is archived (permanently inactive, codes disabled, hidden from management) so past orders keep their records.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Deleted or archived",
              "#/components/schemas/DeletePromotionResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/promotions/{promotionId}/status": {
        post: {
          operationId: "setPromotionStatus",
          summary: "setPromotionStatus",
          description: "Requires a tenant-wide promotions.manage grant and Idempotency-Key.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Target lifecycle status",
            "#/components/schemas/SetPromotionStatusRequest",
          ),
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/{promotionId}/codes": {
        post: {
          operationId: "createPromotionCode",
          summary: "createPromotionCode",
          description: "Requires a tenant-wide promotions.manage grant and Idempotency-Key.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Code and optional maxRedemptions (1 = single-use voucher)",
            "#/components/schemas/CreatePromotionCodeRequest",
          ),
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/codes/{codeId}/status": {
        post: {
          operationId: "setPromotionCodeStatus",
          summary: "setPromotionCodeStatus",
          description: "Requires a tenant-wide promotions.manage grant and Idempotency-Key.",
          tags: ["promotions"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "codeId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Target code status",
            "#/components/schemas/SetPromotionCodeStatusRequest",
          ),
          responses: {
            "200": jsonResponse("Promotion detail", "#/components/schemas/PromotionDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/reports/summary": reportGet(
        "getReportSummary",
        "Tenant-wide operational summary. Requires a tenant-wide reports.read grant. Monetary KPIs are grouped by currency and never combined.",
        [calendarDateParameter("startDate", true), calendarDateParameter("endDate", true)],
        "#/components/schemas/ReportSummaryResponse",
      ),
      "/api/v1/reports/sales": reportGet(
        "getSalesReport",
        "Currency-grouped sales over placed Orders by a bounded view. 'sales by branch' means POS sales by branch; ONLINE orders carry no branch/register/operator. Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          enumQueryParameter(
            "view",
            ["trend", "channel", "brand", "pos_branch", "pos_register", "pos_operator"],
            "trend",
            "Sales breakdown dimension.",
          ),
          enumQueryParameter(
            "bucket",
            ["day", "week", "month"],
            "day",
            "Trend bucket (weeks start Monday).",
          ),
        ],
        "#/components/schemas/SalesReportResponse",
      ),
      "/api/v1/reports/products": reportGet(
        "getProductsReport",
        "Product/variant sales metrics or the precise no_sales_with_current_stock non-moving signal. Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          enumQueryParameter("level", ["product", "variant"], "variant", "Aggregation level."),
          enumQueryParameter(
            "view",
            ["sales", "no_sales_with_current_stock"],
            "sales",
            "Sales ranking or the current-stock non-moving signal.",
          ),
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/ProductsReportResponse",
      ),
      "/api/v1/reports/inventory": reportGet(
        "getInventoryReport",
        "Current balances (current state, not as-of) or event-period movement/receipt/transfer/adjustment views. Requires a tenant-wide reports.read grant. startDate/endDate are required for every view except balances.",
        [
          enumQueryParameter(
            "view",
            ["balances", "movements", "receipts", "transfers", "adjustments"],
            "balances",
            "Inventory report view.",
          ),
          calendarDateParameter("startDate", false),
          calendarDateParameter("endDate", false),
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/InventoryReportResponse",
      ),
      "/api/v1/reports/returns": reportGet(
        "getReturnsReport",
        "Return/refund KPIs by currency and disposition, or product/variant breakdown, over the return-event period. No return-rate KPI in V1. Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          enumQueryParameter(
            "view",
            ["summary", "products", "variants"],
            "summary",
            "Returns report view.",
          ),
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/ReturnsReportResponse",
      ),
      "/api/v1/reports/promotions": reportGet(
        "getPromotionsReport",
        "Per-promotion redemption/discount/order metrics from immutable redemption + adjustment data, grouped by currency. No ROI/profitability. Requires a tenant-wide reports.read grant.",
        [calendarDateParameter("startDate", true), calendarDateParameter("endDate", true)],
        "#/components/schemas/PromotionsReportResponse",
      ),
      "/api/v1/reports/suppliers": reportGet(
        "getSuppliersReport",
        "Per-supplier receipt count, units received, and last receipt over the period. No supplier spend/value (no acquisition cost basis). Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/SuppliersReportResponse",
      ),
      "/api/v1/reports/profitability": reportGet(
        "getProfitabilityReport",
        "Current per-item (variant) selling price, unit cost, profit per unit and margin (basis points) for every non-archived item, one row per active price currency. Cost/profit/margin are null when no unit cost is recorded. No period. Requires a tenant-wide reports.read grant.",
        [reportLimitParameter(), cursorParameter()],
        "#/components/schemas/ProfitabilityReportResponse",
      ),
      "/api/v1/reports/insights": reportGet(
        "getInsightsReport",
        "Business insights for the period: payments by method, sales by tenant-local hour and weekday, sales by category, estimated gross profit (current unit costs), new/returning/walk-in customers and top customers, website order progress and cash awaiting collection, cancellations, current stock health and value, and current customer/supplier balances. Money grouped by currency. Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          {
            name: "lowStockThreshold",
            in: "query",
            required: false,
            description:
              "Items with 1..N units on hand in total count as running low (1-1000). Defaults to the business's saved lowStockThreshold (business settings).",
            schema: { type: "integer", minimum: 1, maximum: 1000 },
          },
        ],
        "#/components/schemas/ReportInsightsResponse",
      ),
      "/api/v1/reports/daily-sales": reportGet(
        "getDailySalesReport",
        "One row per tenant-local day of the period (every day present, max 366): orders (till vs website), units sold, gross/discounts/net, delivery fees, average order, estimated gross profit (current unit costs), returns and refunds booked that day, distinct customers, busiest hour, first/last sale time, payments by method and the top 5 items. Money grouped by currency. Requires a tenant-wide reports.read grant.",
        [calendarDateParameter("startDate", true), calendarDateParameter("endDate", true)],
        "#/components/schemas/DailySalesReportResponse",
      ),
      "/api/v1/reports/cash-shifts": reportGet(
        "getCashShiftReport",
        "Cashier cash drawer shifts that started in the period (business days, max 366, newest first, at most 500): opening and counted cash, the cashier's cash sales, cash they took for customer balances and their cash refunds at a till, expected cash and the difference (counted - expected; positive over, negative short; null when not counted), and whether a shift is still open after its business day ended (overdue). Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          {
            name: "registerId",
            in: "query",
            required: false,
            description: "Only shifts opened on this till.",
            schema: { type: "string", format: "uuid" },
          },
          {
            name: "cashierMembershipId",
            in: "query",
            required: false,
            description: "Only this cashier's shifts.",
            schema: { type: "string", format: "uuid" },
          },
        ],
        "#/components/schemas/CashShiftReportResponse",
      ),
      "/api/v1/reports/product-lifecycle": reportGet(
        "listProductLifecycle",
        "Product lifecycle list: every product, sorted by name, with brand, number of sizes, units on hand now, units sold ever (placed orders), last sale and last activity. Search matches the name, style code or any SKU. Requires a tenant-wide reports.read grant.",
        [
          {
            name: "search",
            in: "query",
            required: false,
            description:
              "Text to find in the product name, style code or a SKU (max 100 characters).",
            schema: { type: "string", maxLength: 100 },
          },
          enumQueryParameter(
            "status",
            ["active", "archived", "all"],
            "active",
            "Which products: not archived (default), archived only, or all.",
          ),
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/ProductLifecycleListResponse",
      ),
      "/api/v1/reports/product-lifecycle/{productId}": reportGet(
        "getProductLifecycle",
        "Everything that happened to one product, newest first: added, sizes added, price history, opening stock, receipts (supplier, reference, unit cost), adjustments, corrections, transfers, stock issues, sales (order, till or website, cashier, customer, quantity, net), cancellations, website orders shipped, returns (reason, restocked, refund), sales/offers, published on the website and archived — with who and where. Also the product, its sizes (price, cost, on hand, sold) and totals; money grouped by currency, profit from current unit costs. 404 when the product is not this business's. Requires a tenant-wide reports.read grant.",
        [
          settingsPathParameter("productId"),
          {
            name: "limit",
            in: "query",
            required: false,
            description:
              "Newest events to return (1-1000, default 300). truncated=true when older ones were left out.",
            schema: { type: "integer", minimum: 1, maximum: 1000, default: 300 },
          },
        ],
        "#/components/schemas/ProductLifecycleResponse",
      ),
      "/api/v1/reports/export": {
        get: {
          operationId: "exportReport",
          tags: ["reports"],
          summary: "exportReport",
          description:
            "Bounded CSV export of one canonical dataset (sales-products, inventory-movements, returns, " +
            "supplier-receipts). Same tenant-wide reports.read authorization, tenant-timezone date " +
            "resolution, and never-combined currency semantics as the JSON reports. UTF-8, RFC 4180, " +
            "with spreadsheet formula-injection neutralization. Bounded to at most 366 days and 50000 " +
            "rows; exceeding the row bound returns 413 and the date bound 422 — never a silent truncation. " +
            "No PDF/XLSX and no generic/scheduled export.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "dataset",
              in: "query",
              required: true,
              description: "The canonical export dataset.",
              schema: {
                type: "string",
                enum: ["sales-products", "inventory-movements", "returns", "supplier-receipts"],
              },
            },
            calendarDateParameter("startDate", true),
            calendarDateParameter("endDate", true),
            enumQueryParameter(
              "level",
              ["product", "variant"],
              "variant",
              "Aggregation level for the sales-products dataset; ignored by other datasets.",
            ),
          ],
          responses: {
            "200": {
              description: "The generated CSV document.",
              content: { "text/csv": { schema: { type: "string" } } },
            },
            ...errorResponses(400, 401, 403, 404, 413, 422),
          },
        },
      },
      "/api/v1/suppliers": {
        get: {
          operationId: "listSuppliers",
          tags: ["suppliers"],
          summary: "listSuppliers",
          description: "Requires a tenant-wide suppliers.read grant.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "limit",
              in: "query",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 25,
              },
            },
            {
              name: "cursor",
              in: "query",
              schema: {
                type: "string",
                maxLength: 1000,
              },
              description:
                "Opaque forward cursor; invalid cursors fail closed. Stable UUID ascending order.",
            },
            {
              name: "search",
              in: "query",
              schema: {
                type: "string",
                minLength: 1,
                maxLength: 200,
              },
              description: "Case-insensitive literal substring in name or code.",
            },
            {
              name: "status",
              in: "query",
              schema: {
                type: "string",
                enum: ["active", "inactive"],
              },
            },
          ],
          responses: {
            "200": {
              description: "Success",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/SupplierListResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
        post: {
          operationId: "createSupplier",
          tags: ["suppliers"],
          summary: "createSupplier",
          description:
            "Requires a tenant-wide suppliers.manage grant and Idempotency-Key. Exact replay returns the original response; changed intent conflicts.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              $ref: "#/components/parameters/IdempotencyKeyHeader",
            },
          ],
          responses: {
            "200": {
              description: "Success",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/Supplier",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/CreateSupplierRequest",
                },
              },
            },
          },
        },
      },
      "/api/v1/suppliers/{supplierId}": {
        get: {
          operationId: "getSupplier",
          tags: ["suppliers"],
          summary: "getSupplier",
          description: "Requires a tenant-wide suppliers.read grant.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "supplierId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
          ],
          responses: {
            "200": {
              description: "Success",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/Supplier",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
        patch: {
          operationId: "updateSupplier",
          tags: ["suppliers"],
          summary: "updateSupplier",
          description:
            "Requires a tenant-wide suppliers.manage grant and Idempotency-Key. Exact replay returns the original response; changed intent conflicts. PATCH status active/inactive implements activation/deactivation. Nullable optional fields may be cleared with null. No DELETE exists.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "supplierId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
            {
              $ref: "#/components/parameters/IdempotencyKeyHeader",
            },
          ],
          responses: {
            "200": {
              description: "Success",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/Supplier",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/UpdateSupplierRequest",
                },
              },
            },
          },
        },
      },
      "/api/v1/suppliers/{supplierId}/receipts": {
        get: {
          operationId: "listSupplierReceipts",
          tags: ["suppliers"],
          summary: "listSupplierReceipts",
          description:
            "Requires a tenant-wide suppliers.read grant. Also requires inventory.read; results include only operations entirely within the caller's inventory location visibility. Supplier name/code are immutable receipt snapshots; product/location display names are current.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "supplierId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
            {
              name: "limit",
              in: "query",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 25,
              },
            },
            {
              name: "cursor",
              in: "query",
              schema: {
                type: "string",
                maxLength: 1000,
              },
              description:
                "Opaque forward cursor; invalid cursors fail closed. Stable UUID ascending order.",
            },
          ],
          responses: {
            "200": {
              description: "Success",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/SupplierReceiptsResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
      },
      "/api/v1/suppliers/purchases": {
        get: supplierRead(
          "listSupplierPurchases",
          "#/components/schemas/SupplierPurchasesResponse",
          [
            uuidQueryParameter("supplierId", "Filter purchases to one supplier."),
            limitParameter(),
            cursorParameter(),
          ],
        ),
        post: supplierWrite(
          "recordSupplierPurchase",
          "#/components/schemas/RecordSupplierPurchaseRequest",
          "#/components/schemas/SupplierPurchase",
        ),
      },
      "/api/v1/suppliers/purchases/{purchaseId}/items": {
        get: supplierRead(
          "supplierPurchaseItems",
          "#/components/schemas/SupplierPurchaseItemsResponse",
          [settingsPathParameter("purchaseId")],
        ),
      },
      "/api/v1/suppliers/{supplierId}/payments": {
        get: supplierRead("listSupplierPayments", "#/components/schemas/SupplierPaymentsResponse", [
          settingsPathParameter("supplierId"),
          limitParameter(),
          cursorParameter(),
        ]),
        post: supplierWrite(
          "recordSupplierPayment",
          "#/components/schemas/RecordSupplierPaymentRequest",
          "#/components/schemas/SupplierPayment",
          [settingsPathParameter("supplierId")],
        ),
      },
      "/api/v1/suppliers/dues": {
        get: supplierRead("supplierDues", "#/components/schemas/SupplierDuesResponse"),
      },
      "/api/v1/suppliers/reminders": {
        get: supplierRead(
          "listSupplierReminders",
          "#/components/schemas/SupplierRemindersResponse",
          [
            uuidQueryParameter("supplierId", "Filter reminders to one supplier."),
            enumQueryParameter("status", ["pending", "done"], undefined, "Filter reminder status."),
            {
              name: "dueOnly",
              in: "query",
              required: false,
              description:
                "Return only pending reminders whose tenant-local lead window has opened.",
              schema: { type: "boolean" },
            },
          ],
        ),
        post: supplierWrite(
          "createSupplierReminder",
          "#/components/schemas/CreateSupplierReminderRequest",
          "#/components/schemas/SupplierReminder",
        ),
      },
      "/api/v1/suppliers/reminders/{reminderId}": {
        patch: supplierWrite(
          "updateSupplierReminder",
          "#/components/schemas/UpdateSupplierReminderRequest",
          "#/components/schemas/SupplierReminder",
          [settingsPathParameter("reminderId")],
        ),
        delete: supplierWrite(
          "deleteSupplierReminder",
          "#/components/schemas/EmptyRequest",
          "#/components/schemas/DeleteSupplierReminderResponse",
          [settingsPathParameter("reminderId")],
        ),
      },
      "/api/v1/staff": {
        get: {
          operationId: "listStaff",
          tags: ["staff"],
          summary: "listStaff",
          description: "Requires a tenant-wide staff.read grant.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            limitParameter(),
            cursorParameter(),
            {
              name: "search",
              in: "query",
              required: false,
              description: "Case-insensitive literal substring in identity display name or email.",
              schema: { type: "string", minLength: 1, maxLength: 200 },
            },
            {
              name: "status",
              in: "query",
              required: false,
              schema: {
                type: "string",
                enum: ["invited", "active", "suspended", "deactivated"],
              },
            },
            uuidQueryParameter("roleId", "Filter to memberships currently assigned this role."),
          ],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffListResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        post: {
          operationId: "createStaff",
          tags: ["staff"],
          summary: "createStaff",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Creates an active " +
            "membership for an already-provisioned identity; there is no invitation delivery. Exact " +
            "replay returns the original response; changed intent conflicts.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Identity to link.",
            "#/components/schemas/CreateStaffRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/without-login": {
        post: {
          operationId: "createStaffWithoutLogin",
          tags: ["staff"],
          summary: "Create a team member without system access",
          description:
            "Requires tenant-wide staff.manage and Idempotency-Key. Creates an active staff membership for attendance and payroll with no login credential or role assignment.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Team member name.",
            "#/components/schemas/CreateStaffWithoutLoginRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 409, 422, 500),
          },
        },
      },
      "/api/v1/attendance/clock-out-all": {
        post: {
          operationId: "clockOutAll",
          tags: ["attendance"],
          summary: "Clock out everyone still clocked in (optionally at one branch).",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody("Branch filter.", "#/components/schemas/ClockOutAllRequest"),
          responses: {
            "200": jsonResponse("The closed entries.", "#/components/schemas/ClockOutAllResponse"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/settings/backups": {
        get: {
          operationId: "getBackupStatus",
          tags: ["settings"],
          summary: "Backup settings, whether backups work on this computer, and the last runs.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Backups.", "#/components/schemas/BackupStatus"),
            ...errorResponses(401, 403, 500),
          },
        },
        post: {
          operationId: "runBackup",
          tags: ["settings"],
          summary: "Back up the database now into the chosen folder.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Backups after the run.", "#/components/schemas/BackupStatus"),
            ...errorResponses(401, 403, 422, 500, 503),
          },
        },
      },
      "/api/v1/settings/backups/file": {
        get: {
          operationId: "downloadBackupFile",
          tags: ["settings"],
          summary:
            "Download a backup kept on the hosted server, to save it on the till's computer.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "name",
              in: "query",
              required: true,
              schema: { type: "string", pattern: "^zee-backup-\\d{8}-\\d{6}\\.dump$" },
            },
          ],
          responses: {
            "200": {
              description: "The backup file (pg_dump custom format).",
              content: {
                "application/octet-stream": { schema: { type: "string", format: "binary" } },
              },
            },
            ...errorResponses(401, 403, 404, 500),
          },
        },
      },
      "/api/v1/settings/backups/photos": {
        get: {
          operationId: "listBackupPhotos",
          tags: ["settings"],
          summary: "Every photo file, so a till can copy the ones it does not have yet.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Photo files.", "#/components/schemas/BackupPhotoList"),
            ...errorResponses(401, 403, 500),
          },
        },
      },
      "/api/v1/attendance/payroll-cycle": {
        get: {
          operationId: "getPayrollCycleSettings",
          tags: ["attendance"],
          summary: "Get monthly payroll cycle settings",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/PayrollCycleSettings"),
            ...errorResponses(401, 403, 500),
          },
        },
        put: {
          operationId: "updatePayrollCycleSettings",
          tags: ["attendance"],
          summary: "Update monthly payroll cycle settings",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "Cycle settings.",
            "#/components/schemas/PayrollCycleSettings",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/PayrollCycleSettings"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/attendance/payroll-cycle/due": {
        get: {
          operationId: "getPayrollDue",
          tags: ["attendance"],
          summary: "Get previous cycle payroll due",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/PayrollDue"),
            ...errorResponses(401, 403, 500),
          },
        },
      },
      "/api/v1/attendance/payroll-cycle/pay": {
        post: {
          operationId: "markPayrollPaid",
          tags: ["attendance"],
          summary: "Mark previous payroll cycle paid",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "Optional payment note.",
            "#/components/schemas/MarkPayrollPaidRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/PayrollDue"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/staff/eligible-identities": {
        get: {
          operationId: "findEligibleStaffIdentitiesByEmail",
          tags: ["staff"],
          summary: "findEligibleStaffIdentitiesByEmail",
          description:
            "Requires a tenant-wide staff.manage grant. Resolves an existing account by EXACT email " +
            "(case-insensitive, trimmed) so a manager can add it as staff — this is a confirmation " +
            "lookup, NOT a browsable directory: there is no display-name, partial, substring, or " +
            "wildcard search, and no pagination. Returns already-provisioned, active identities that " +
            "do not yet hold a membership in this tenant, with a minimal projection; never reveals " +
            "other tenants' membership relationships. An unknown email, an inactive identity, and an " +
            "already-a-member identity are indistinguishable (all return an empty list). Because " +
            "primary_email is not unique, the response is an explicit 0..N list ordered by identity id " +
            "ascending (bounded to 50 exact matches): 0 items = no eligible account; 1 item = an " +
            "unambiguous account; more than 1 = multiple provisioned identities share the exact email, " +
            "and the client MUST require explicit selection and MUST NOT silently choose one (the " +
            "server never collapses or prefers a match). Does not create identities or send invitations.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "email",
              in: "query",
              required: true,
              description:
                "Exact email of the existing account to link (trimmed, case-insensitive).",
              schema: { type: "string", minLength: 1, maxLength: 320 },
            },
          ],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/EligibleIdentitiesResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/assignable-roles": {
        get: {
          operationId: "listAssignableStaffRoles",
          tags: ["staff"],
          summary: "listAssignableStaffRoles",
          description:
            "Requires a tenant-wide staff.manage grant. The canonical catalog of EXISTING roles in the " +
            "caller's own tenant that may be selected for a Role+Scope assignment — use it instead of " +
            "deriving options from assignments other staff already hold. Read-only: it creates, edits " +
            "and deletes nothing, and role/permission authoring remains out of scope. Archived roles " +
            "are excluded (assignment rejects them). Anti-delegation: a role appears only when every " +
            "active permission it carries is already held by the caller tenant-wide — the same subset " +
            "rule the assignment write enforces. The filter is a convenience, NOT the authorization " +
            "boundary: POST /role-assignments re-runs the check independently, so knowing a role id " +
            "grants nothing and no role name is ever interpreted. Ordered by role name ascending.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, limitParameter(), cursorParameter()],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/AssignableStaffRolesResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/assignable-scopes": {
        get: {
          operationId: "listAssignableStaffScopes",
          tags: ["staff"],
          summary: "listAssignableStaffScopes",
          description:
            "Requires a tenant-wide staff.manage grant. The canonical catalog of EXISTING active access " +
            "scopes in the caller's own tenant that may be selected for a Role+Scope assignment. " +
            "Read-only: scope and scope-target authoring remains out of scope. Scopes are NOT filtered " +
            "against the caller because a scope carries no authority of its own — it only narrows where " +
            "an assigned role's permissions apply, and the role is already subset-filtered. Explicit " +
            "scopes project their existing targets (brand / branch / warehouse / inventory_location) " +
            "with the display name read from the referenced record; no label is invented and every " +
            "target is tenant-bound by composite foreign key. Tenant-mode scopes have no targets. " +
            "Ordered by scope name ascending.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, limitParameter(), cursorParameter()],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/AssignableStaffScopesResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}": {
        get: {
          operationId: "getStaffMember",
          tags: ["staff"],
          summary: "getStaffMember",
          description: "Requires a tenant-wide staff.read grant.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        patch: {
          operationId: "updateStaffStatus",
          tags: ["staff"],
          summary: "updateStaffStatus",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Transitions membership " +
            "lifecycle (activate/suspend/revoke). A revoked (deactivated) member can only be reactivated; a " +
            "deleted one cannot. The last active " +
            "staff.manage membership cannot be suspended or revoked.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody(
            "Target lifecycle status.",
            "#/components/schemas/UpdateStaffStatusRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        delete: {
          operationId: "deleteStaffMember",
          tags: ["staff"],
          summary: "deleteStaffMember",
          description:
            "SDK 0.74. Requires a tenant-wide staff.manage grant and Idempotency-Key. Deletes a DEACTIVATED " +
            "membership (never the caller's own; 409 STAFF_NOT_DEACTIVATED otherwise). A member with no " +
            "history is erased (outcome deleted); one that sales, shifts or logs still reference is kept for " +
            "them but hidden from the team, sign-in and future payroll (outcome removed).",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody("Empty object.", "#/components/schemas/DeleteStaffRequest"),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/DeleteStaffResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/profile": {
        put: {
          operationId: "updateStaffProfile",
          tags: ["staff"],
          summary: "updateStaffProfile",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Edits the tenant-scoped staff display name, position, and phone without changing a linked login identity.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody(
            "Tenant staff profile.",
            "#/components/schemas/UpdateStaffProfileRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/role-assignments": {
        post: {
          operationId: "assignStaffRole",
          tags: ["staff"],
          summary: "assignStaffRole",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Assigns an existing tenant " +
            "role + access scope to the membership. Anti-escalation: the role's permission set must be a " +
            "subset of the caller's own current tenant-wide permissions.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody(
            "Role and access scope to assign.",
            "#/components/schemas/AssignStaffRoleRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/offline-pin": {
        put: {
          operationId: "setStaffOfflinePin",
          tags: ["staff"],
          summary: "setStaffOfflinePin",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Sets or rotates the staff " +
            "member's OFFLINE-unlock PIN — a credential independent of their online PIN — used " +
            "by the POS offline cashier when the device has no connection. The PIN is sealed server-side " +
            "(AES-256-GCM) and never stored or returned in plaintext; the offline bootstrap later emits a " +
            "device-bound scrypt verifier derived from it. Anti-escalation: the target's held permissions " +
            "must be a subset of the caller's own tenant-wide permissions. Returns 503 when the server has " +
            "no offline-PIN key configured.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody(
            "The offline-unlock PIN to set.",
            "#/components/schemas/SetStaffOfflinePinRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/SetStaffOfflinePinResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/role-assignments/{assignmentId}": {
        delete: {
          operationId: "unassignStaffRole",
          tags: ["staff"],
          summary: "unassignStaffRole",
          description:
            "Requires a tenant-wide staff.manage grant and Idempotency-Key. Revokes an active " +
            "assignment (history-preserving; never deleted). Cannot strand the tenant's last active " +
            "staff.manage membership.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "assignmentId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            idempotencyKeyHeaderParameter,
          ],
          requestBody: jsonRequestBody(
            "Optional unassignment reason.",
            "#/components/schemas/UnassignStaffRoleRequest",
          ),
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/return-eligibility": {
        get: {
          operationId: "getReturnEligibility",
          tags: ["returns"],
          summary: "getReturnEligibility",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
          ],
          responses: {
            "200": {
              description: "Canonical return state.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ReturnEligibilityResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
      },
      "/api/v1/orders/{orderId}/returns": {
        get: {
          operationId: "listReturns",
          tags: ["returns"],
          summary: "listReturns",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
            {
              name: "limit",
              in: "query",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 25,
              },
            },
            {
              name: "cursor",
              in: "query",
              schema: {
                type: "string",
                format: "uuid",
              },
            },
          ],
          responses: {
            "200": {
              description: "Canonical return state.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ReturnHistoryResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
        post: {
          operationId: "createReturn",
          tags: ["returns"],
          summary: "Accept received merchandise and initiate its server-calculated refund.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
            {
              $ref: "#/components/parameters/IdempotencyKeyHeader",
            },
          ],
          responses: {
            "200": {
              description: "Canonical return state.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ReturnDetailResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/CreateReturnRequest",
                },
              },
            },
          },
        },
      },
      "/api/v1/returns/{returnId}": {
        get: {
          operationId: "getReturn",
          tags: ["returns"],
          summary: "getReturn",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "returnId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
          ],
          responses: {
            "200": {
              description: "Canonical return state.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ReturnDetailResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
        },
      },
      "/api/v1/returns/{returnId}/refund": {
        post: {
          operationId: "settleRefund",
          tags: ["returns"],
          summary: "Attest an actual manual cash refund. Electronic settlement is not supported.",
          security: [
            {
              accountToken: [],
            },
          ],
          parameters: [
            {
              $ref: "#/components/parameters/TenantIdHeader",
            },
            {
              name: "returnId",
              in: "path",
              required: true,
              schema: {
                type: "string",
                format: "uuid",
              },
            },
            {
              $ref: "#/components/parameters/IdempotencyKeyHeader",
            },
          ],
          responses: {
            "200": {
              description: "Canonical return state.",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/ReturnDetailResponse",
                  },
                },
              },
            },
            "400": {
              $ref: "#/components/responses/Error400",
            },
            "401": {
              $ref: "#/components/responses/Error401",
            },
            "403": {
              $ref: "#/components/responses/Error403",
            },
            "404": {
              $ref: "#/components/responses/Error404",
            },
            "409": {
              $ref: "#/components/responses/Error409",
            },
            "422": {
              $ref: "#/components/responses/Error422",
            },
            "500": {
              $ref: "#/components/responses/Error500",
            },
          },
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/SettleRefundRequest",
                },
              },
            },
          },
        },
      },
      "/api/v1/storefront/checkout": {
        post: {
          operationId: "checkout",
          summary: "Place a guest online order with authoritative pricing and stock reservations.",
          description:
            "Public configured tenant/brand context. Requires a stable Idempotency-Key. COD is enabled only by server-owned routing configuration; payment stays pending. PRICE_CHANGED returns the current total in error.details[0].value before business mutation. Exact replay returns the original placement result, not live order status.",
          tags: ["Storefront"],
          security: [],
          parameters: [idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Customer purchase intent",
            "#/components/schemas/CheckoutRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Canonical online order placement result",
              "#/components/schemas/CheckoutResult",
            ),
            ...errorResponses(400, 409, 422, 500),
          },
        },
      },
      "/api/v1/health": {
        get: {
          operationId: "getHealth",
          responses: {
            "200": {
              description: "API is healthy",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/HealthResponse" },
                },
              },
            },
          },
        },
      },
      "/api/v1/setup": {
        get: {
          operationId: "getInstallationSetup",
          tags: ["setup"],
          summary: "Whether this installation still needs its one-time setup.",
          description:
            "Public. Returns only the phase, so either app knows what to show before anybody is signed in.",
          security: [],
          responses: {
            "200": jsonResponse("Setup phase.", "#/components/schemas/InstallationSetup"),
            ...errorResponses(500),
          },
        },
        post: credentialOperation(
          "createBusiness",
          "setup",
          "Creates the installation's single business and its owner account atomically, authorized by the activation key Shifted made for this computer (SDK 0.72; it replaced the setup code), which it also saves. 409 once a business exists; exact replay returns the original result. The owner then signs in normally.",
          "CreateBusinessRequest",
          "CreateBusinessResponse",
          {
            parameters: [idempotencyKeyHeaderParameter],
            statuses: [400, 403, 409, 413, 422, 500],
          },
        ),
      },
      "/api/v1/license": {
        get: {
          operationId: "getLicenseStatus",
          tags: ["setup"],
          summary: "Whether the shop is activated, and the machine code to send for a key.",
          description:
            "Public. Every other call answers 403 LICENSE_REQUIRED until the shop is activated (except health and setup), and 403 LICENSE_EXPIRED for changes after the end date (read-only).",
          security: [],
          responses: {
            "200": jsonResponse("Licence status.", "#/components/schemas/LicenseStatus"),
            ...errorResponses(500),
          },
        },
        post: credentialOperation(
          "activateLicense",
          "setup",
          "Activates or renews the shop with an activation key made for this computer's machine code. 422 when the key is not valid here.",
          "ActivateLicenseRequest",
          "LicenseStatus",
          { statuses: [400, 413, 422, 500] },
        ),
      },
      "/api/v1/auth/login": {
        post: credentialOperation(
          "login",
          "auth",
          "Admin Mobile sign-in with username and password. Unknown usernames and wrong passwords are indistinguishable; repeated failures lock the username for a growing delay.",
          "AccountLoginRequest",
          "AccountLoginResponse",
          { statuses: [400, 401, 413, 429, 500] },
        ),
      },
      "/api/v1/auth/recover": {
        post: credentialOperation(
          "recoverAccount",
          "auth",
          "Sets a new password with the account's single-use recovery code and signs every phone out.",
          "AccountRecoverRequest",
          "AccountDone",
          { statuses: [400, 401, 413, 422, 429, 500] },
        ),
      },
      "/api/v1/auth/recover-pin": {
        post: credentialOperation(
          "recoverPin",
          "auth",
          "Sets a new till PIN with the account's single-use recovery code. The code is used up and a new one is returned, shown once (ADR-049).",
          "PinRecoverRequest",
          "RecoveryCode",
          { statuses: [400, 401, 413, 429, 500] },
        ),
      },
      "/api/v1/auth/reset-pin": {
        post: credentialOperation(
          "resetPinAtSignIn",
          "auth",
          "A manager sets a new till PIN for someone on the sign-in screen, with their own username and PIN. Same rules as the Team page; nobody is signed in (ADR-049).",
          "SignInPinResetRequest",
          "AccountDone",
          { statuses: [400, 401, 403, 404, 413, 429, 500, 503] },
        ),
      },
      "/api/v1/auth/rescue-code": {
        post: credentialOperation(
          "ownerRescueCode",
          "auth",
          "The request code an owner who lost the password, PIN and recovery code reads to Shifted. Every username gets one and it reveals nothing (ADR-049).",
          "OwnerRescueCodeRequest",
          "OwnerRescueCode",
          { statuses: [400, 413, 500] },
        ),
      },
      "/api/v1/auth/rescue": {
        post: credentialOperation(
          "ownerRescue",
          "auth",
          "Shifted's signed rescue key sets the owner's new till PIN and a new recovery code, shown once. A key works once (ADR-049).",
          "OwnerRescueRequest",
          "RecoveryCode",
          { statuses: [400, 413, 422, 500] },
        ),
      },
      "/api/v1/auth/logout": {
        post: credentialOperation(
          "logout",
          "auth",
          "Ends the Admin Mobile session the request carries. Safe to repeat.",
          null,
          "AccountDone",
          { security: accountSecurity, statuses: [500] },
        ),
      },
      "/api/v1/me/password": {
        post: credentialOperation(
          "changePassword",
          "me",
          "Changes the caller's own password. Their other phones are signed out; this session stays.",
          "ChangePasswordRequest",
          "AccountDone",
          {
            parameters: [tenantHeaderParameter],
            security: accountSecurity,
            statuses: [400, 401, 403, 413, 422, 429, 500],
          },
        ),
      },
      "/api/v1/me/recovery-code": {
        post: credentialOperation(
          "createRecoveryCode",
          "me",
          "Issues a new single-use recovery code, shown once, and cancels the previous one.",
          "CreateRecoveryCodeRequest",
          "RecoveryCode",
          {
            parameters: [tenantHeaderParameter],
            security: accountSecurity,
            statuses: [400, 401, 403, 413, 422, 429, 500],
          },
        ),
      },
      "/api/v1/me/push-device": {
        put: {
          operationId: "registerPushDevice",
          tags: ["me"],
          summary: "Get new-order alerts on this phone.",
          description:
            "Admin Mobile registers its Expo push token after sign-in. Requires orders.read. A token " +
            "follows the member who signed in on that phone last.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "The phone's Expo push token, platform and language.",
            "#/components/schemas/RegisterPushDeviceRequest",
          ),
          responses: {
            "200": jsonResponse("Registered.", "#/components/schemas/PushDeviceResponse"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
        delete: {
          operationId: "unregisterPushDevice",
          tags: ["me"],
          summary: "Stop new-order alerts on this phone.",
          description: "Called on sign out. Only removes the signed-in member's own phone.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "The phone's Expo push token.",
            "#/components/schemas/UnregisterPushDeviceRequest",
          ),
          responses: {
            "200": jsonResponse("Removed.", "#/components/schemas/PushDeviceResponse"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/password": {
        put: credentialOperation(
          "setStaffPassword",
          "staff",
          "Gives, resets or (null) removes a team member's Admin Mobile password and signs their phones out. Requires tenant-wide staff.manage and authority over everything the person can do.",
          "SetMemberPasswordRequest",
          "AccountDone",
          {
            parameters: [tenantHeaderParameter, settingsPathParameter("membershipId")],
            security: accountSecurity,
            statuses: [400, 401, 403, 404, 409, 413, 422, 500],
          },
        ),
      },
      "/api/v1/me/tenants": {
        get: {
          operationId: "getMyTenants",
          tags: ["me"],
          summary: "List the caller's own selectable active tenants.",
          description:
            "Identity-scoped bootstrap. Requires only a valid session (no X-Tenant-Id) and returns " +
            "solely the verified caller's own active memberships against active tenants.",
          security: accountSecurity,
          responses: {
            "200": jsonResponse(
              "The caller's active memberships and selectable tenants.",
              "#/components/schemas/MeTenants",
            ),
            ...errorResponses(401, 403, 500),
          },
        },
      },
      "/api/v1/me/context": {
        get: {
          operationId: "getMyContext",
          tags: ["me"],
          summary: "Read the caller's effective read capability for a tenant.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse(
              "The caller's permission-specific read context.",
              "#/components/schemas/MeContextResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/products": {
        get: {
          operationId: "listProducts",
          tags: ["catalog"],
          summary: "List products in the caller's catalog read scope.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            uuidQueryParameter("brandId", "Restrict to a single in-tenant brand."),
            {
              name: "status",
              in: "query",
              required: false,
              description: "Restrict to a product status.",
              schema: { type: "string", enum: ["draft", "active", "archived"] },
            },
            limitParameter(),
            cursorParameter(),
          ],
          responses: {
            "200": jsonResponse(
              "A page of product summaries.",
              "#/components/schemas/ProductListResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        post: {
          operationId: "createProduct",
          tags: ["catalog-management"],
          summary: "Create a product in a brand.",
          description:
            "Creates a draft product in the target brand. Requires catalog.author over the brand and a " +
            "required Idempotency-Key header; a replay with the same key and body returns the original " +
            "product, and the same key with a different body is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The product to create.",
            "#/components/schemas/CreateProductRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created product identity and lifecycle state.",
              "#/components/schemas/ProductWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}": {
        get: {
          operationId: "getProduct",
          tags: ["catalog"],
          summary: "Read a single product's detail.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The product detail.",
              "#/components/schemas/ProductDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        patch: {
          operationId: "updateProduct",
          tags: ["catalog-management"],
          summary: "Update a product's editable fields.",
          description:
            "Replaces the product's name, slug, style code, and description. Requires catalog.author " +
            "over the product's brand and a required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The updated product fields.",
            "#/components/schemas/UpdateProductRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The updated product identity.",
              "#/components/schemas/ProductUpdatedResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/status": {
        post: {
          operationId: "setProductStatus",
          tags: ["catalog-management"],
          summary: "Change a product's internal lifecycle status.",
          description:
            "Activates, deactivates (active to draft), or archives a product. A published product " +
            "cannot be deactivated (unpublish first); archiving force-unpublishes. Requires " +
            "catalog.author over the product's brand and a required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The target lifecycle status.",
            "#/components/schemas/SetProductStatusRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The product's new lifecycle and publication state.",
              "#/components/schemas/ProductWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/publication": {
        post: {
          operationId: "publishProduct",
          tags: ["catalog-management"],
          summary: "Publish a product to the Storefront.",
          description:
            "Publishes an active product that has at least one active, priced variant. Requires the " +
            "distinct catalog.publish permission over the product's brand and a required " +
            "Idempotency-Key header. A structurally unsellable product is a 422.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("An empty object.", "#/components/schemas/EmptyRequest"),
          responses: {
            "200": jsonResponse(
              "The product's published state.",
              "#/components/schemas/PublishProductResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        delete: {
          operationId: "unpublishProduct",
          tags: ["catalog-management"],
          summary: "Unpublish a product from the Storefront.",
          description:
            "Removes a product from the public Storefront while leaving its canonical catalog state " +
            "intact. Requires catalog.publish over the product's brand and a required Idempotency-Key " +
            "header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("An empty object.", "#/components/schemas/EmptyRequest"),
          responses: {
            "200": jsonResponse(
              "The product's unpublished state.",
              "#/components/schemas/UnpublishProductResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/variants": {
        post: {
          operationId: "createVariant",
          tags: ["catalog-management"],
          summary: "Create a variant under a product.",
          description:
            "Creates an active variant with a unique SKU. Requires catalog.author over the product's " +
            "brand and a required Idempotency-Key header; a duplicate SKU is a 409.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The variant to create.",
            "#/components/schemas/CreateVariantRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created variant identity.",
              "#/components/schemas/CreateVariantResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/variants/{variantId}/price": {
        put: {
          operationId: "setVariantPrice",
          tags: ["catalog-management"],
          summary: "Set a variant's active base price for a currency.",
          description:
            "Writes a new active price in minor units and archives the prior active price for that " +
            "currency (history retained). Requires catalog.author over the variant's brand and a " +
            "required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "variantId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The currency and minor-unit amount.",
            "#/components/schemas/SetVariantPriceRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The new active price.",
              "#/components/schemas/SetVariantPriceResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/variants/{variantId}/cost": {
        put: {
          operationId: "setVariantCost",
          tags: ["catalog-management"],
          summary: "Set a variant's current cost basis for inventory valuation.",
          description:
            "Overwrites the variant's current unit cost in minor units (the merchant cost basis used " +
            "for inventory valuation). Requires catalog.author over the variant's brand and a " +
            "required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "variantId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The minor-unit unit cost.",
            "#/components/schemas/SetVariantCostRequest",
          ),
          responses: {
            "200": jsonResponse("The updated cost.", "#/components/schemas/SetVariantCostResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/media/upload-intent": {
        post: {
          operationId: "createProductMediaUploadIntent",
          tags: ["catalog-management"],
          summary: "Authorize a product media upload and get a server-controlled destination.",
          description:
            "Returns a tenant/product-scoped storage bucket and path (and a signed upload URL when " +
            "object storage is reachable). The client can never choose an arbitrary destination. " +
            "Requires catalog.author over the product's brand. This is not a durable mutation and " +
            "requires no Idempotency-Key.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The intended content type and optional variant/file name.",
            "#/components/schemas/CreateMediaUploadIntentRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The authorized upload destination.",
              "#/components/schemas/MediaUploadIntentResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/products/{productId}/media": {
        get: {
          operationId: "listProductMedia",
          summary: "listProductMedia",
          description:
            "SDK 0.53: the product's active photos in display order (main photo first). catalog.author on its brand.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],

          responses: {
            "200": jsonResponse("Result", "#/components/schemas/ProductMediaListResponse"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        post: {
          operationId: "registerProductMedia",
          tags: ["catalog-management"],
          summary: "Register a product media reference.",
          description:
            "Records an object-storage reference (never a binary) for a product, optionally scoped to " +
            "a variant, optionally marked primary. Requires catalog.author over the product's brand " +
            "and a required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The media reference to register.",
            "#/components/schemas/RegisterProductMediaRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The registered media identity.",
              "#/components/schemas/RegisterProductMediaResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/media/{mediaId}": {
        patch: {
          operationId: "updateProductMedia",
          summary: "updateProductMedia",
          description: "SDK 0.53: change the photo's description and/or make it the main photo.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "mediaId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("Request", "#/components/schemas/UpdateProductMediaRequest"),
          responses: {
            "200": jsonResponse("Result", "#/components/schemas/UpdateProductMediaResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 500),
          },
        },
        delete: {
          operationId: "archiveProductMedia",
          tags: ["catalog-management"],
          summary: "Archive a product media reference.",
          description:
            "Soft-archives a media reference (never a hard delete). Requires catalog.author over the " +
            "media's brand and a required Idempotency-Key header.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "mediaId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("An empty object.", "#/components/schemas/EmptyRequest"),
          responses: {
            "200": jsonResponse(
              "The archived media identity.",
              "#/components/schemas/ArchiveProductMediaResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/storefront/products": {
        get: {
          operationId: "listPublishedProducts",
          tags: ["storefront"],
          summary: "List published products for a storefront tenant.",
          description:
            "Public, unauthenticated. Returns only published, publicly sellable products for the " +
            "given tenant (optionally narrowed to a brand). No internal lifecycle, cost, exact stock, " +
            "or unpublished data is ever returned.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            uuidQueryParameter("brandId", "Restrict to a single in-tenant brand."),
            {
              name: "limit",
              in: "query",
              required: false,
              description: "Maximum products (1-200, default 50).",
              schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "A list of published products.",
              "#/components/schemas/PublicProductListResponse",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/products/{slug}": {
        get: {
          operationId: "getPublishedProduct",
          tags: ["storefront"],
          summary: "Read a single published product by slug.",
          description:
            "Public, unauthenticated. Returns the published product for the given tenant and slug, or " +
            "404 if it is missing or unpublished.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            { name: "slug", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": jsonResponse(
              "The published product detail.",
              "#/components/schemas/PublicProductDetailResponse",
            ),
            ...errorResponses(400, 404, 500),
          },
        },
      },
      "/api/v1/collections": {
        get: {
          operationId: "listCollections",
          tags: ["catalog-management"],
          summary: "List collections in the caller's tenant.",
          description:
            "Lists all collections (any status) for the tenant with product counts. Requires " +
            "catalog.author tenant-wide.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse(
              "All collections for the tenant.",
              "#/components/schemas/CollectionListResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
        post: {
          operationId: "createCollection",
          tags: ["catalog-management"],
          summary: "Create a collection.",
          description:
            "Creates a draft collection. Requires catalog.author tenant-wide and an Idempotency-Key " +
            "header; a replay with the same key and body returns the original collection, and the same " +
            "key with a different body is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The collection to create.",
            "#/components/schemas/CreateCollectionRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created collection identity and status.",
              "#/components/schemas/CollectionWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 409, 422, 500),
          },
        },
      },
      "/api/v1/collections/{collectionId}": {
        get: {
          operationId: "getCollection",
          tags: ["catalog-management"],
          summary: "Read a collection with its ordered product membership.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "collectionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The collection detail and product ids.",
              "#/components/schemas/CollectionDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        patch: {
          operationId: "updateCollection",
          tags: ["catalog-management"],
          summary: "Update a collection's name, slug and description.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The collection fields to update.",
            "#/components/schemas/UpdateCollectionRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The updated collection id.",
              "#/components/schemas/CollectionUpdatedResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/collections/{collectionId}/status": {
        post: {
          operationId: "setCollectionStatus",
          tags: ["catalog-management"],
          summary: "Publish, unpublish (draft) or archive a collection.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The target collection status.",
            "#/components/schemas/SetCollectionStatusRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The collection id and new status.",
              "#/components/schemas/CollectionWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/collections/{collectionId}/products": {
        put: {
          operationId: "setCollectionProducts",
          tags: ["catalog-management"],
          summary: "Replace a collection's full ordered product membership.",
          description:
            "Sets the authoritative, position-ordered product list for the collection in one atomic " +
            "command. An empty array clears the collection.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The ordered product ids.",
            "#/components/schemas/SetCollectionProductsRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The collection id and resulting product count.",
              "#/components/schemas/SetCollectionProductsResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/categories": {
        get: {
          operationId: "listCategories",
          tags: ["catalog-management"],
          summary: "List categories in the caller's tenant.",
          description:
            "Lists every category (any status) with its parent and direct product count. Requires " +
            "catalog.author tenant-wide, or catalog.read over any brand (selling channels group by it).",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("All categories.", "#/components/schemas/CategoryListResponse"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
        post: {
          operationId: "createCategory",
          tags: ["catalog-management"],
          summary: "Create a category.",
          description:
            "Creates an active category, optionally under a parent (e.g. Men → T-Shirts). Requires catalog.author tenant-wide and an Idempotency-Key header.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Create a category.",
            "#/components/schemas/CreateCategoryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created category id and status.",
              "#/components/schemas/CategoryWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/categories/{categoryId}": {
        patch: {
          operationId: "updateCategory",
          tags: ["catalog-management"],
          summary: "Update a category.",
          description:
            "Updates name, slug, description, parent and position. Moving a category inside itself or a descendant is rejected (409 CATEGORY_CYCLE).",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "categoryId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Update a category.",
            "#/components/schemas/UpdateCategoryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The updated category id.",
              "#/components/schemas/CategoryUpdatedResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/categories/{categoryId}/status": {
        post: {
          operationId: "setCategoryStatus",
          tags: ["catalog-management"],
          summary: "Archive or restore a category.",
          description:
            "Archived categories, and their descendants, are hidden from the Storefront.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "categoryId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Archive or restore a category.",
            "#/components/schemas/SetCategoryStatusRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The category id and new status.",
              "#/components/schemas/CategoryWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/categories/{categoryId}/size-guide": {
        put: {
          operationId: "setCategorySizeGuide",
          tags: ["catalog-management"],
          summary: "Replace or clear a category's size guide.",
          description:
            "Sets the size chart shown on the Storefront for products in this category and its " +
            "descendants (a product uses its nearest category with a guide). Send null to remove it.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "categoryId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The complete size guide, or null.",
            "#/components/schemas/SetCategorySizeGuideRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The category id and whether it now has a guide.",
              "#/components/schemas/SetCategorySizeGuideResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/vendors": {
        get: {
          operationId: "listVendors",
          tags: ["catalog-management"],
          summary: "List brands (vendors) in the caller's tenant.",
          description:
            "Lists every vendor (the labels the tenant sells, e.g. Zara; shown as Brand in the apps) of " +
            "any status with its product count. Requires catalog.author tenant-wide, or catalog.read " +
            "over any brand (selling channels search by it).",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("All vendors.", "#/components/schemas/VendorListResponse"),
            ...errorResponses(400, 401, 403, 500),
          },
        },
        post: {
          operationId: "createVendor",
          tags: ["catalog-management"],
          summary: "Create a brand (vendor).",
          description:
            "Creates an active vendor. Requires catalog.author tenant-wide and an Idempotency-Key header.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Create a vendor.",
            "#/components/schemas/CreateVendorRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created vendor id and status.",
              "#/components/schemas/VendorWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/vendors/{vendorId}": {
        patch: {
          operationId: "updateVendor",
          tags: ["catalog-management"],
          summary: "Update a brand (vendor).",
          description:
            "Updates name, slug and position. A duplicate slug is rejected (409 SLUG_CONFLICT).",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "vendorId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Update a vendor.",
            "#/components/schemas/UpdateVendorRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The updated vendor id.",
              "#/components/schemas/VendorUpdatedResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/vendors/{vendorId}/status": {
        post: {
          operationId: "setVendorStatus",
          tags: ["catalog-management"],
          summary: "Archive or restore a brand (vendor).",
          description:
            "An archived vendor is hidden from the Storefront; its products stay listed without a brand.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "vendorId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Archive or restore a vendor.",
            "#/components/schemas/SetVendorStatusRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The vendor id and new status.",
              "#/components/schemas/VendorWriteResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/vendor": {
        put: {
          operationId: "setProductVendor",
          tags: ["catalog-management"],
          summary: "Set or clear a product's brand (vendor).",
          description: "Sets the label the product is made by; send vendorId null to clear it.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Set a product's vendor.",
            "#/components/schemas/SetProductVendorRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The product id and vendor id.",
              "#/components/schemas/SetProductVendorResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/categories": {
        put: {
          operationId: "setProductCategories",
          tags: ["catalog-management"],
          summary: "Replace a product's category membership.",
          description:
            "Sets the product's complete list of categories in one atomic command. An empty array removes the product from every category.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Replace a product's category membership.",
            "#/components/schemas/SetProductCategoriesRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The product id and category count.",
              "#/components/schemas/SetProductCategoriesResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/variants/{variantId}/options": {
        put: {
          operationId: "setVariantOptions",
          tags: ["catalog-management"],
          summary: "Replace a variant's option values.",
          description:
            "Sets the variant's complete option selection (e.g. Size M, Colour Black). Options and values are product-local, matched case-insensitively and created on first use. Two variants of one product cannot share the same selection (409 VARIANT_OPTIONS_CONFLICT).",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "variantId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Replace a variant's option values.",
            "#/components/schemas/SetVariantOptionsRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The variant id and canonical option signature.",
              "#/components/schemas/SetVariantOptionsResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/products/{productId}/option-values": {
        patch: {
          operationId: "updateOptionValues",
          tags: ["catalog-management"],
          summary: "Set swatch colours and order of option values.",
          description:
            "Updates the swatch colour (#rrggbb, null clears) and display position of existing option values of the product.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Set swatch colours and order of option values.",
            "#/components/schemas/UpdateOptionValuesRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The product id and number of values updated.",
              "#/components/schemas/UpdateOptionValuesResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/sales": {
        get: {
          operationId: "listSales",
          summary: "listSales",
          description:
            "Catalog sales (per-unit online price reductions). Requires a tenant-wide promotions.read grant.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Success", "#/components/schemas/SaleListResponse"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        post: {
          operationId: "createSale",
          summary: "createSale",
          description:
            "Requires a tenant-wide promotions.manage grant and Idempotency-Key. Exact replay returns the original sale. " +
            "A sale reduces the online unit price of every product, one collection, or selected products; the lowest matching sale price wins.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Sale configuration",
            "#/components/schemas/CreateSaleRequest",
          ),
          responses: {
            "200": jsonResponse("Sale", "#/components/schemas/Sale"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/sales/{saleId}": {
        get: {
          operationId: "getSale",
          summary: "getSale",
          description: "Requires a tenant-wide promotions.read grant.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "saleId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Sale", "#/components/schemas/Sale"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        patch: {
          operationId: "updateSale",
          summary: "updateSale",
          description:
            "Requires a tenant-wide promotions.manage grant and Idempotency-Key. Every field is editable.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "saleId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Fields to change",
            "#/components/schemas/UpdateSaleRequest",
          ),
          responses: {
            "200": jsonResponse("Sale", "#/components/schemas/Sale"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
        delete: {
          operationId: "deleteSale",
          summary: "deleteSale",
          description:
            "Requires a tenant-wide promotions.manage grant. Past orders keep their charged price.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "saleId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Deleted", "#/components/schemas/DeleteSaleResponse"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/sales/{saleId}/status": {
        post: {
          operationId: "setSaleStatus",
          summary: "setSaleStatus",
          description: "Requires a tenant-wide promotions.manage grant and Idempotency-Key.",
          tags: ["sales"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "saleId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Target status",
            "#/components/schemas/SetSaleStatusRequest",
          ),
          responses: {
            "200": jsonResponse("Sale", "#/components/schemas/Sale"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/storefront-content": {
        get: {
          operationId: "getStorefrontContent",
          summary: "getStorefrontContent",
          description:
            "Storefront home-page hero + featured picks. Requires a tenant-wide catalog.author grant.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Storefront content", "#/components/schemas/StorefrontContent"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        put: {
          operationId: "updateStorefrontContent",
          summary: "updateStorefrontContent",
          description:
            "Replaces the whole content document. Requires a tenant-wide catalog.author grant and Idempotency-Key. " +
            "Featured ids must belong to the tenant; the hero image must come from the hero-image intent.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Full content document",
            "#/components/schemas/UpdateStorefrontContentRequest",
          ),
          responses: {
            "200": jsonResponse("Storefront content", "#/components/schemas/StorefrontContent"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/storefront-content/hero-image-intent": {
        post: {
          operationId: "createStorefrontHeroImageIntent",
          summary: "createStorefrontHeroImageIntent",
          description:
            "Mints a server-chosen, tenant-scoped hero image destination and (when Storage is reachable) a signed upload URL. " +
            "Requires a tenant-wide catalog.author grant.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "Image content type",
            "#/components/schemas/CreateStorefrontHeroImageIntentRequest",
          ),
          responses: {
            "200": jsonResponse("Upload intent", "#/components/schemas/StorefrontHeroImageIntent"),
            ...errorResponses(400, 401, 403, 404, 422, 500),
          },
        },
      },
      "/api/v1/catalog-images/upload-intent": {
        post: {
          operationId: "createCatalogImageIntent",
          summary: "createCatalogImageIntent",
          description:
            "SDK 0.53: server-chosen destination for a collection cover or category image. catalog.author tenant-wide.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody(
            "Request",
            "#/components/schemas/CreateCatalogImageIntentRequest",
          ),
          responses: {
            "200": jsonResponse("Result", "#/components/schemas/CatalogImageIntent"),
            ...errorResponses(400, 401, 403, 404, 422, 500),
          },
        },
      },
      "/api/v1/collections/{collectionId}/image": {
        put: {
          operationId: "setCollectionImage",
          summary: "setCollectionImage",
          description:
            "SDK 0.53: set or clear (null) the collection's custom cover. catalog.author tenant-wide.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "collectionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("Request", "#/components/schemas/SetCatalogImageRequest"),
          responses: {
            "200": jsonResponse("Result", "#/components/schemas/SetCollectionImageResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 500),
          },
        },
      },
      "/api/v1/categories/{categoryId}/image": {
        put: {
          operationId: "setCategoryImage",
          summary: "setCategoryImage",
          description:
            "SDK 0.53: set or clear (null) the category's website image. catalog.author tenant-wide.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "categoryId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("Request", "#/components/schemas/SetCatalogImageRequest"),
          responses: {
            "200": jsonResponse("Result", "#/components/schemas/SetCategoryImageResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 500),
          },
        },
      },
      "/api/v1/products/{productId}/media/order": {
        put: {
          operationId: "reorderProductMedia",
          summary: "reorderProductMedia",
          description:
            "SDK 0.53: the complete order of the product's active photos; the first becomes the main photo.",
          tags: ["catalog"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "productId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Request",
            "#/components/schemas/ReorderProductMediaRequest",
          ),
          responses: {
            "200": jsonResponse("Result", "#/components/schemas/ReorderProductMediaResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 500),
          },
        },
      },
      "/api/v1/storefront-site-text": {
        get: {
          operationId: "getStorefrontSiteText",
          summary: "getStorefrontSiteText",
          description:
            "Storefront site text (promo bar, home section titles, brand note, sign-up box, promise boxes, footer, SEO, contact, " +
            "FAQ / Terms / Shipping & returns pages). Requires a tenant-wide catalog.author grant.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse("Site text", "#/components/schemas/StorefrontSiteText"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
        put: {
          operationId: "updateStorefrontSiteText",
          summary: "updateStorefrontSiteText",
          description:
            "Replaces the whole site text document; null or missing keys mean the website's built-in text. " +
            "A missing ar, arabicWebsite or hiddenBoxes keeps the saved choice. " +
            "Requires a tenant-wide catalog.author grant and Idempotency-Key.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Full site text document",
            "#/components/schemas/UpdateStorefrontSiteTextRequest",
          ),
          responses: {
            "200": jsonResponse("Site text", "#/components/schemas/StorefrontSiteText"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/storefront/site-text": {
        get: {
          operationId: "getPublicStorefrontSiteText",
          tags: ["storefront"],
          summary: "Read the storefront's editable site text.",
          description:
            "Public, unauthenticated. Missing keys mean the website's built-in text; unknown or inactive " +
            "tenants read an empty document.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Site text", "#/components/schemas/PublicStorefrontSiteText"),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront-translations": {
        get: {
          operationId: "listStorefrontTranslations",
          summary: "listStorefrontTranslations",
          description:
            "SDK 0.73: every saved Arabic text of one entity type (product, category, collection, vendor, " +
            "promotion or home). Requires a tenant-wide catalog.author grant.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "entityType",
              in: "query",
              required: true,
              schema: {
                type: "string",
                enum: ["product", "category", "collection", "vendor", "promotion", "home"],
              },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Translations",
              "#/components/schemas/StorefrontTranslationListResponse",
            ),
            ...errorResponses(400, 401, 403, 422, 500),
          },
        },
      },
      "/api/v1/storefront-translations/{entityType}/{entityId}": {
        put: {
          operationId: "updateStorefrontTranslation",
          summary: "updateStorefrontTranslation",
          description:
            "SDK 0.73: replaces one entity's Arabic text (blank values dropped; all blank removes it). For " +
            "entityType home the id is ignored (the tenant's own hero). Requires a tenant-wide " +
            "catalog.author grant and Idempotency-Key.",
          tags: ["storefront-content"],
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "entityType",
              in: "path",
              required: true,
              schema: {
                type: "string",
                enum: ["product", "category", "collection", "vendor", "promotion", "home"],
              },
            },
            {
              name: "entityId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The entity's whole Arabic text",
            "#/components/schemas/UpdateStorefrontTranslationRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Saved translation",
              "#/components/schemas/UpdateStorefrontTranslationResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/storefront/translations": {
        get: {
          operationId: "getPublicStorefrontTranslations",
          tags: ["storefront"],
          summary: "Read the shop's Arabic names, descriptions and hero text.",
          description:
            "Public, unauthenticated (SDK 0.73). Keyed by entity id; anything missing shows its original " +
            "text. Unknown or inactive tenants read empty maps.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "locale",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["ar"] },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Translations",
              "#/components/schemas/PublicStorefrontTranslations",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/content": {
        get: {
          operationId: "getPublicStorefrontContent",
          tags: ["storefront"],
          summary: "Read the storefront home-page content (hero + featured picks).",
          description:
            "Public, unauthenticated. Only publicly visible products and collections are returned, in the curated order. " +
            "hero is null until the tenant saves content.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "brandId",
              in: "query",
              required: false,
              description: "Restrict featured products to one brand.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Storefront content",
              "#/components/schemas/PublicStorefrontContent",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/delivery": {
        get: {
          operationId: "getStorefrontDeliveryOptions",
          tags: ["storefront"],
          summary: "Delivery areas, fees and free-delivery threshold for a storefront brand.",
          description:
            "Public, unauthenticated. Active delivery zones in display order. An empty list means " +
            "delivery is free and checkout needs no zone.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "brandId",
              in: "query",
              required: true,
              description: "The storefront brand.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Delivery options.", "#/components/schemas/PublicDeliveryOptions"),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/categories": {
        get: {
          operationId: "listStorefrontCategories",
          tags: ["storefront"],
          summary: "List the storefront tenant's category tree.",
          description:
            "Public, unauthenticated. Returns active categories (with an all-active ancestry) that hold " +
            "at least one publicly visible product directly or in a descendant. Use parentId to build " +
            "the tree; productCount includes descendants.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The published category list.",
              "#/components/schemas/PublicCategoryListResponse",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/vendors": {
        get: {
          operationId: "listStorefrontVendors",
          tags: ["storefront"],
          summary: "List the brands (vendors) the storefront sells.",
          description:
            "Public, unauthenticated. Returns active vendors that hold at least one publicly visible " +
            "product, in display order, with productCount.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The published vendor list.",
              "#/components/schemas/PublicVendorListResponse",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/best-sellers": {
        get: {
          operationId: "listStorefrontBestSellers",
          tags: ["storefront"],
          summary: "Rank the storefront's best-selling products.",
          description:
            "Public, unauthenticated. Returns ids of publicly visible products ranked by units sold " +
            "on placed orders (POS and online) over the last `days` days, best first. Unit counts are " +
            "never exposed. Empty when nothing has sold in the window.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "brandId",
              in: "query",
              required: false,
              description: "Only rank this brand's products.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "days",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 365, default: 90 },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 50, default: 12 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Product ids, best first.",
              "#/components/schemas/PublicBestSellersResponse",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/subscribe": {
        post: {
          operationId: "subscribeToStorefront",
          tags: ["storefront"],
          summary: "Sign up an email for drop alerts.",
          description:
            "Public, unauthenticated. Adds the email to the tenant's sign-up list (once per address, " +
            "case-insensitive). The response is identical whether or not the address was already " +
            "listed. 404 STOREFRONT_UNAVAILABLE when the tenant or brand is not an active storefront.",
          requestBody: jsonRequestBody(
            "The tenant, optional brand, email and sign-up source.",
            "#/components/schemas/StorefrontSubscribeRequest",
          ),
          responses: {
            "200": jsonResponse("Signed up.", "#/components/schemas/StorefrontSubscribeResponse"),
            ...errorResponses(400, 404, 500),
          },
        },
      },
      "/api/v1/storefront/orders/track": {
        post: {
          operationId: "trackStorefrontOrder",
          tags: ["storefront"],
          summary: "Track an online order by its number and checkout phone.",
          description:
            "Public, unauthenticated. POST so the phone never appears in a URL. A wrong number and a " +
            "wrong phone both answer 404 ORDER_NOT_FOUND. After 8 misses for one order number within 15 " +
            "minutes, lookups for that number answer 429 TOO_MANY_ATTEMPTS. Shows first name and city " +
            "only, never the street address or email.",
          requestBody: jsonRequestBody(
            "Tenant, optional brand, order number and phone.",
            "#/components/schemas/StorefrontTrackOrderRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The order's progress.",
              "#/components/schemas/StorefrontTrackedOrder",
            ),
            ...errorResponses(400, 404, 429, 500),
          },
        },
      },
      "/api/v1/storefront/site": {
        get: {
          operationId: "getStorefrontSite",
          tags: ["storefront"],
          summary: "Which shop this installation's website serves.",
          description:
            "Public, unauthenticated. site is null until the first business completes guided shop " +
            "setup. Later businesses never replace the linked one.",
          responses: {
            "200": jsonResponse("The linked shop.", "#/components/schemas/StorefrontSite"),
            ...errorResponses(500),
          },
        },
      },
      "/api/v1/storefront/returns-policy": {
        get: {
          operationId: "getStorefrontReturnPolicy",
          tags: ["storefront"],
          summary: "The store's return policy for website copy.",
          description:
            "Public, unauthenticated. acceptingReturns follows the tenant's return settings; windowDays " +
            "is the admin-editable return window in days from placing the order (null = no limit or " +
            "not accepting). Unknown or inactive tenants answer acceptingReturns false.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The return policy.",
              "#/components/schemas/StorefrontReturnPolicy",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/return-requests": {
        post: {
          operationId: "requestStorefrontReturn",
          tags: ["storefront"],
          summary: "Ask to return delivered items from an online order.",
          description:
            "Public, unauthenticated; identified like tracking (order number + checkout phone). Opens a " +
            "request for staff and moves no stock or money. Quantities are capped by what was delivered, " +
            "minus returns and open requests. 422 RETURNS_DISABLED / ORDER_CANCELLED / " +
            "RETURN_WINDOW_EXPIRED / NOT_YET_DELIVERED / NOTHING_TO_RETURN; 409 RETURN_QUANTITY_EXCEEDED.",
          requestBody: jsonRequestBody(
            "The order, lines with quantities and reasons, refund or exchange, optional note.",
            "#/components/schemas/StorefrontReturnRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The request reference (e.g. 1042-R1).",
              "#/components/schemas/StorefrontReturnRequestResponse",
            ),
            ...errorResponses(400, 404, 409, 422, 429, 500),
          },
        },
      },
      "/api/v1/return-requests": {
        get: {
          operationId: "listReturnRequests",
          tags: ["returns"],
          summary: "List customer return requests.",
          description:
            "Newest first. status defaults to open (requested + approved). Requires returns.read. " +
            "awaitingDecision counts every request still waiting for a first decision.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "status",
              in: "query",
              required: false,
              schema: {
                type: "string",
                enum: ["open", "requested", "approved", "declined", "completed", "all"],
                default: "open",
              },
            },
            {
              name: "orderId",
              in: "query",
              required: false,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Return requests, newest first.",
              "#/components/schemas/ReturnRequestListResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/return-requests/{requestId}/status": {
        post: {
          operationId: "updateReturnRequestStatus",
          tags: ["returns"],
          summary: "Approve, decline or complete a customer return request.",
          description:
            "Requires returns.create on the order brand and Idempotency-Key. requested -> approved | " +
            "declined; approved -> completed | declined. Repeating the current status is a no-op.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "requestId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "The new status and an optional staff note.",
            "#/components/schemas/UpdateReturnRequestStatus",
          ),
          responses: {
            "200": jsonResponse("The updated request.", "#/components/schemas/ReturnRequest"),
            ...errorResponses(400, 401, 403, 404, 409, 500),
          },
        },
      },
      "/api/v1/subscribers": {
        get: {
          operationId: "listSubscribers",
          tags: ["customers"],
          summary: "List storefront email sign-ups.",
          description: "Newest first, with the tenant's total. Requires orders.read.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 1000, default: 200 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Sign-ups, newest first.",
              "#/components/schemas/SubscriberListResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/subscribers/{subscriberId}": {
        delete: {
          operationId: "removeSubscriber",
          tags: ["customers"],
          summary: "Remove one storefront email sign-up.",
          description:
            "Deletes the sign-up (for example on the person's request). Requires settings.manage.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "subscriberId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Removed.", "#/components/schemas/RemoveSubscriberResponse"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/storefront/collections": {
        get: {
          operationId: "listPublishedCollections",
          tags: ["storefront"],
          summary: "List published collections for a storefront tenant.",
          description:
            "Public, unauthenticated. Returns only active collections that own at least one publicly " +
            "visible product, each with a cover image and product count.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              description: "Maximum collections (1-200, default 50).",
              schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "A list of published collections.",
              "#/components/schemas/PublicCollectionListResponse",
            ),
            ...errorResponses(400, 500),
          },
        },
      },
      "/api/v1/storefront/collections/{slug}": {
        get: {
          operationId: "getPublishedCollection",
          tags: ["storefront"],
          summary: "Read a single published collection by slug with its products.",
          description:
            "Public, unauthenticated. Returns the active collection for the given tenant and slug with " +
            "its ordered, publicly visible products, or 404 if missing or not public.",
          parameters: [
            {
              name: "tenantId",
              in: "query",
              required: true,
              description: "The tenant the storefront serves.",
              schema: { type: "string", format: "uuid" },
            },
            { name: "slug", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": jsonResponse(
              "The published collection detail.",
              "#/components/schemas/PublicCollectionDetailResponse",
            ),
            ...errorResponses(400, 404, 500),
          },
        },
      },
      "/api/v1/inventory": {
        get: {
          operationId: "listInventory",
          tags: ["inventory"],
          summary:
            "List inventory balances in the caller's inventory read scope, plus the tenant-wide lowStockThreshold.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            uuidQueryParameter(
              "inventoryLocationId",
              "Restrict to a single in-tenant inventory location.",
            ),
            uuidQueryParameter("variantId", "Restrict to a single variant."),
            limitParameter(),
            cursorParameter(),
          ],
          responses: {
            "200": jsonResponse(
              "A page of inventory balances.",
              "#/components/schemas/InventoryListResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/inventory/channels": {
        get: {
          operationId: "getInventoryChannels",
          tags: ["inventory"],
          summary: "Read the Website/POS stock split of an inventory location.",
          description:
            "Returns the location's channel stock mode and, unless it is legacy, the website / pos / " +
            "unallocated buckets per variant with derived reserved and available quantities. Requires " +
            "inventory.read over the location.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              ...uuidQueryParameter("inventoryLocationId", "The in-tenant inventory location."),
              required: true,
            },
          ],
          responses: {
            "200": jsonResponse(
              "The channel stock state.",
              "#/components/schemas/InventoryChannelStateResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/inventory/channels/initialize": {
        post: {
          operationId: "initializeInventoryChannels",
          tags: ["inventory"],
          summary: "Set up Website/POS stock channels for an inventory location.",
          description:
            "Moves the location from legacy to shadow mode and places all existing stock in the " +
            "unallocated bucket (no split is guessed). Customer-facing stock is unchanged. Calling it again " +
            "is a no-op that returns initialized=false. Requires inventory.adjust over the location and an " +
            "Idempotency-Key header.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The location to set up.",
            "#/components/schemas/InitializeInventoryChannelsRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The location's channel mode after the call.",
              "#/components/schemas/InitializeInventoryChannelsResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/channels/allocations": {
        post: {
          operationId: "allocateInventoryChannels",
          tags: ["inventory"],
          summary: "Split stock between Website and POS at an inventory location.",
          description:
            "Sets absolute Website and POS quantities per variant; unallocated is the remainder. The split " +
            "cannot exceed on-hand, cannot leave Website below open website reservations, and cannot leave " +
            "POS below reserved POS stock (422). An optional expectedBalanceVersion per line makes a split " +
            "built from stale numbers a 409. Locations that are still legacy are a 409. Requires " +
            "inventory.adjust over the location and an Idempotency-Key header; an exact replay returns the " +
            "same run and a same-key/different-body request is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The split to apply.",
            "#/components/schemas/AllocateInventoryChannelsRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The allocation run and the post-commit buckets of every variant in the split.",
              "#/components/schemas/AllocateInventoryChannelsResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/receipts": {
        post: {
          operationId: "receiveInventory",
          tags: ["inventory"],
          summary: "Receive stock into an inventory location.",
          description:
            "Records received stock at a single in-tenant inventory location. Requires the " +
            "inventory.receive permission over the target location and a required Idempotency-Key " +
            "header; a replay with the same key and body is not applied twice, and the same key with a " +
            "different body is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The receipt to record.",
            "#/components/schemas/ReceiveInventoryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The recorded receipt and observed post-commit balance.",
              "#/components/schemas/ReceiveInventoryResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/adjustments": {
        post: {
          operationId: "adjustInventory",
          tags: ["inventory"],
          summary: "Reconcile an inventory count to a physically observed on-hand.",
          description:
            "Reconciles the balance at a single in-tenant inventory location to a counted on-hand, " +
            "guarded by the version it was counted against (optimistic concurrency). Requires the " +
            "inventory.adjust permission over the target location and a required Idempotency-Key " +
            "header. A stale expectedVersion is a 409; a same-key/different-body replay is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The physical count to reconcile.",
            "#/components/schemas/AdjustInventoryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The authoritative before/after balance for the reconciliation.",
              "#/components/schemas/AdjustInventoryResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/transfers": {
        post: {
          operationId: "transferInventory",
          tags: ["inventory"],
          summary: "Transfer stock between two inventory locations.",
          description:
            "Atomically moves stock from a source to a destination inventory location. Requires the " +
            "inventory.transfer permission over BOTH the source and the destination location and a " +
            "required Idempotency-Key header. Insufficient source stock is a 409; a same-key/" +
            "different-body replay is a 409.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "The transfer to record.",
            "#/components/schemas/TransferInventoryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The recorded transfer and observed post-commit balances of both sides.",
              "#/components/schemas/TransferInventoryResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders": {
        get: {
          operationId: "listOrders",
          tags: ["orders"],
          summary: "List orders in the caller's orders read scope.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "channel",
              in: "query",
              required: false,
              description: "Restrict to a channel.",
              schema: { type: "string", enum: ["pos", "online"] },
            },
            uuidQueryParameter("brandId", "Restrict to a single in-tenant brand."),
            uuidQueryParameter("branchId", "Restrict to a single in-tenant branch."),
            {
              name: "status",
              in: "query",
              required: false,
              description: "Restrict to an order status.",
              schema: { type: "string", enum: ["placed", "cancelled"] },
            },
            limitParameter(),
            cursorParameter(),
          ],
          responses: {
            "200": jsonResponse(
              "A page of order summaries.",
              "#/components/schemas/OrderListResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}": {
        get: {
          operationId: "getOrder",
          tags: ["orders"],
          summary: "Read a single order's detail and fulfillment progress.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The order detail with embedded fulfillment progress.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/fulfillments": {
        post: {
          operationId: "fulfillOrder",
          tags: ["orders"],
          summary: "Fulfil lines of an online order from its reserved stock location.",
          description:
            "Online orders only. Requires orders.fulfill on the order brand and inventory.issue on the reserved location, plus Idempotency-Key. The server resolves the location from the order reservations. Exact replay returns the original fulfillment; changed intent conflicts.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Lines and quantities to fulfil.",
            "#/components/schemas/FulfillOrderRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/confirm": {
        post: {
          operationId: "confirmOrder",
          tags: ["orders"],
          summary: "Record that staff confirmed an online order with the customer.",
          description:
            "Online orders only. Requires orders.fulfill on the order brand and Idempotency-Key. Required before anything ships (fulfillment is refused with ORDER_NOT_CONFIRMED until then). Refused (409) for a cancelled order; confirming again replays.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Empty object; the actor and time are server-derived.",
            "#/components/schemas/ConfirmOrderRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/cancel": {
        post: {
          operationId: "cancelOrder",
          tags: ["orders"],
          summary: "Cancel an unfulfilled online order and release its stock reservations.",
          description:
            "Online orders only. Requires orders.cancel on the order brand and Idempotency-Key. Refused (409) once any fulfillment exists; cancelling an already-cancelled order replays.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Optional cancellation reason.",
            "#/components/schemas/CancelOrderRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/collect-payment": {
        post: {
          operationId: "collectOrderPayment",
          tags: ["orders"],
          summary:
            "Mark a fully shipped online cash-on-delivery order delivered and its cash collected.",
          description:
            "Online cash-on-delivery orders only. Requires orders.fulfill on the order brand and Idempotency-Key. Captures the payment's own checkout amount and records who collected it, so tracking shows Delivered and returns become refundable. Refused (409) until every line has shipped (ORDER_NOT_FULLY_SHIPPED), for a cancelled order (ORDER_CANCELLED) and for POS orders (ORDER_CHANNEL_UNSUPPORTED); collecting again replays.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "orderId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Empty object; the amount and collector are server-derived.",
            "#/components/schemas/CollectOrderPaymentRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/context": {
        get: {
          operationId: "getPosContext",
          tags: ["pos"],
          summary: "List active registers the caller is fully authorized to sell from.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          responses: {
            "200": jsonResponse(
              "The caller's server-derived register selling contexts.",
              "#/components/schemas/PosContextResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/pos/cash-shifts/advance-staff": {
        get: {
          operationId: "listAdvanceStaff",
          tags: ["pos"],
          summary: "Who can get a staff advance from this till's drawer.",
          description:
            "SDK 0.86: active staff, with or without a sign-in, names only, for the till's staff advance (سلفة) picker. Authorized like the cash drawer itself (selling rights on the till).",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "registerId",
              in: "query",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse("Active staff", "#/components/schemas/AdvanceStaffListResponse"),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/pos/cash-shifts/current": {
        get: {
          operationId: "getCurrentCashShift",
          tags: ["pos"],
          summary: "The cashier's open cash drawer shift, if any.",
          description:
            "Lets a cashier carry on with their open shift on any till, and a till that lost its local copy pick it back up. With no open shift, endedToday is the shift the cashier already ended this business day (for businesses with one shift per day). The cashier is the caller unless cashierMembershipId names the staff member signed in on the till. Requires orders.create on the till's branch.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "registerId",
              in: "query",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "cashierMembershipId",
              in: "query",
              required: false,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The open shift or null.",
              "#/components/schemas/CurrentCashShiftResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/pos/cash-shifts/{shiftId}/open": {
        put: {
          operationId: "openCashShift",
          tags: ["pos"],
          summary: "Start the cashier's cash drawer shift with the counted opening cash.",
          description:
            "The shift id and openedAt come from the till, so a shift started offline is sent later. The same request again returns the same shift; different figures for the same id are a 409. The cashier's older shift that was never ended closes uncounted at the end of its business day (or at the new opening, if earlier). Requires orders.create on the till's branch.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "shiftId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Cash drawer count.",
            "#/components/schemas/OpenCashShiftRequest",
          ),
          responses: {
            "200": jsonResponse("The shift.", "#/components/schemas/CashShift"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/cash-shifts/{shiftId}/close": {
        put: {
          operationId: "closeCashShift",
          tags: ["pos"],
          summary: "End a cashier's cash drawer shift with the counted closing cash.",
          description:
            "Returns the shift with expected cash (opening + the cashier's cash sales + cash they took for customer balances - their cash refunds at a till) and the difference (counted - expected; positive over, negative short). The same request again returns the same shift; a different count is a 409. Requires orders.create on the till's branch.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "shiftId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Cash drawer count.",
            "#/components/schemas/CloseCashShiftRequest",
          ),
          responses: {
            "200": jsonResponse("The shift.", "#/components/schemas/CashShift"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/cash-shifts/{shiftId}/movements/{movementId}": {
        put: {
          operationId: "recordCashMovement",
          tags: ["pos"],
          summary: "Record cash put into or taken out of the drawer during a shift.",
          description:
            "Cash in / cash out with a reason. The till makes the movement id; the same request again returns the same shift. Expected cash at close counts cash in and subtracts cash out. Requires orders.create on the till's branch.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "shiftId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "movementId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Cash movement.",
            "#/components/schemas/RecordCashMovementRequest",
          ),
          responses: {
            "200": jsonResponse("The shift.", "#/components/schemas/CashShift"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/reports/activity": reportGet(
        "getActivityReport",
        "SDK 0.79: who did what in the period, newest first: cash in/out of a drawer, closed shifts with their difference, approvals (granted and refused), instant discounts, returns, refunds paid, cancelled and refused orders, customer payments, price changes, stock corrections, expenses, payroll, settings and staff changes. attention=true keeps only what deserves an owner's look. Requires a tenant-wide reports.read grant.",
        [
          calendarDateParameter("startDate", true),
          calendarDateParameter("endDate", true),
          {
            name: "attention",
            in: "query",
            required: false,
            description: "true = only what deserves a look.",
            schema: { type: "boolean", default: false },
          },
          reportLimitParameter(),
          cursorParameter(),
        ],
        "#/components/schemas/ActivityReportResponse",
      ),
      "/api/v1/expenses": reportGet(
        "listExpenses",
        "SDK 0.79: the shop's running costs (rent, electricity, supplies…) of the period with their total, newest first; removed ones are left out. Requires a tenant-wide reports.read grant.",
        [calendarDateParameter("startDate", true), calendarDateParameter("endDate", true)],
        "#/components/schemas/ExpenseListResponse",
      ),
      "/api/v1/expenses/{expenseId}": {
        put: {
          operationId: "recordExpense",
          tags: ["settings"],
          summary: "Record a shop expense.",
          description:
            "SDK 0.79. The caller makes the id, so sending the same expense again changes nothing; the same id with other details is a 409. Requires settings.manage.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, settingsPathParameter("expenseId")],
          requestBody: jsonRequestBody("The expense.", "#/components/schemas/RecordExpenseRequest"),
          responses: {
            "200": jsonResponse("The recorded expense.", "#/components/schemas/Expense"),
            ...errorResponses(400, 401, 403, 409, 422, 500),
          },
        },
        delete: {
          operationId: "removeExpense",
          tags: ["settings"],
          summary: "Remove a shop expense recorded by mistake.",
          description:
            "SDK 0.79. It stops counting but stays in the activity report. Requires settings.manage.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, settingsPathParameter("expenseId")],
          responses: {
            "200": jsonResponse("Removed.", "#/components/schemas/VoidExpenseResponse"),
            ...errorResponses(400, 401, 403, 404, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/delivery-refused": {
        post: {
          operationId: "refuseDelivery",
          tags: ["orders"],
          summary: "Record that the customer refused the parcel.",
          description:
            "SDK 0.79. Shipped, unpaid online orders only: closes the order, cancels its cash-on-delivery payment and, with restock, puts the items back where they were shipped from. Recording it twice changes nothing. Requires orders.fulfill on the order's brand. 409 when nothing was shipped, the order was cancelled, or the money was collected (record a return instead).",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, settingsPathParameter("orderId")],
          requestBody: jsonRequestBody(
            "What happened.",
            "#/components/schemas/RefuseDeliveryRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/orders/{orderId}/shipment": {
        put: {
          operationId: "setOrderShipment",
          tags: ["orders"],
          summary: "Save the courier and tracking number of an online order.",
          description:
            "SDK 0.79. Shown to staff and to the customer on the tracking page; may be corrected later. Requires orders.fulfill on the order's brand.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, settingsPathParameter("orderId")],
          requestBody: jsonRequestBody(
            "Courier and tracking number.",
            "#/components/schemas/SetOrderShipmentRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The refreshed order detail.",
              "#/components/schemas/OrderDetailResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 422, 500),
          },
        },
      },
      "/api/v1/pos/approvers": {
        get: {
          operationId: "listPosApprovers",
          tags: ["pos"],
          summary: "Who may approve at a till.",
          description:
            "SDK 0.79: active people who may approve a discount or a return on this till and have a PIN or override password, so the cashier picks a name. Never includes the caller. Requires orders.create on the till's branch.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "registerId",
              in: "query",
              required: true,
              description: "",
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "The people who may approve.",
              "#/components/schemas/PosApproverListResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/pos/staff-logins/{membershipId}/add": {
        post: {
          operationId: "addPosLogin",
          tags: ["pos"],
          summary: "Give someone already on the team a till sign-in.",
          description:
            "SDK 0.79. Sets a username and PIN, and adds the role, for a person who was added without a sign-in (409 when they already have one). Requires tenant-wide staff.manage; nobody can hand out permissions they do not hold.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            settingsPathParameter("membershipId"),
          ],
          requestBody: jsonRequestBody("The sign-in.", "#/components/schemas/AddPosLoginRequest"),
          responses: {
            "200": jsonResponse("The refreshed staff detail.", "#/components/schemas/StaffDetail"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/receipts/bulk": {
        post: {
          operationId: "receiveInventoryMany",
          tags: ["inventory"],
          summary: "Receive every size of a delivery at once.",
          description:
            "SDK 0.79. One location, up to 200 sizes, all or nothing, in a single stock movement. Requires inventory.receive on the location and an Idempotency-Key.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody("The delivery.", "#/components/schemas/ReceiveManyRequest"),
          responses: {
            "200": jsonResponse(
              "The recorded delivery.",
              "#/components/schemas/ReceiveManyResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/inventory/unstocked": {
        get: {
          operationId: "listUnstockedVariants",
          tags: ["inventory"],
          summary: "Sizes that never had stock at a location.",
          description:
            "SDK 0.79: at most 1,000 active sizes without a stock record at the location, so a new product can be found and received. Requires inventory.read on the location.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "inventoryLocationId",
              in: "query",
              required: true,
              description: "",
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "search",
              in: "query",
              required: false,
              description: "Part of a product name, SKU or barcode.",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": jsonResponse("The sizes.", "#/components/schemas/UnstockedVariantsResponse"),
            ...errorResponses(400, 401, 403, 404, 422, 500),
          },
        },
      },
      "/api/v1/products/details": {
        get: {
          operationId: "listProductDetails",
          tags: ["products"],
          summary: "List products with their full details.",
          description:
            "SDK 0.79: the product list (same filters, visibility and cursor) with sizes, prices, options, media and codes, so a till loads its shelf in a few requests.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            uuidQueryParameter("brandId", "Restrict to a single in-tenant brand."),
            {
              name: "status",
              in: "query",
              required: false,
              description: "Restrict to a product status.",
              schema: { type: "string", enum: ["draft", "active", "archived"] },
            },
            limitParameter(),
            cursorParameter(),
          ],
          responses: {
            "200": jsonResponse(
              "One page of products.",
              "#/components/schemas/ProductDetailListResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/storefront/orders/cancel": {
        post: {
          operationId: "cancelStorefrontOrder",
          tags: ["storefront"],
          summary: "The shopper cancels their own order.",
          description:
            "Public, unauthenticated (SDK 0.79). Proven by order number and checkout phone, like tracking. Only while nothing was shipped or paid; otherwise 409 TOO_LATE_TO_CANCEL. Releases the reserved stock.",
          requestBody: jsonRequestBody(
            "Tenant, optional brand, order number and phone.",
            "#/components/schemas/StorefrontTrackOrderRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The cancelled order.",
              "#/components/schemas/StorefrontTrackedOrder",
            ),
            ...errorResponses(400, 404, 409, 429, 500),
          },
        },
      },
      "/api/v1/pos/approvals": {
        post: {
          operationId: "requestPosApproval",
          tags: ["pos"],
          summary: "A manager approves an over-limit discount or a return at the till.",
          description:
            "The manager picks their name and types their till PIN or override password. Answers with a one-use approval id (10 minutes) for the sale's or return's approvalId. Five wrong tries on a till lock it for 10 minutes (429).",
          security: accountSecurity,
          parameters: [tenantHeaderParameter],
          requestBody: jsonRequestBody("Approval.", "#/components/schemas/PosApprovalRequest"),
          responses: {
            "200": jsonResponse("Approved.", "#/components/schemas/PosApprovalResponse"),
            ...errorResponses(400, 401, 403, 404, 422, 429, 500),
          },
        },
      },
      "/api/v1/pos/availability": {
        get: {
          operationId: "getPosAvailability",
          tags: ["pos"],
          summary: "Read on-hand stock for a register the caller is authorized to sell from.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "registerId",
              in: "query",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Register inventory availability.",
              "#/components/schemas/PosAvailabilityResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/pos/sync-conflicts": {
        get: {
          operationId: "listPosSyncConflicts",
          tags: ["pos"],
          summary: "Read the post-sync conflict report of emergency offline POS operation.",
          description:
            "ADR-042 §13.5. Read-only report of business conflicts the server detected while syncing offline commands (shared-stock shortfall after a Website sale, voucher, possible duplicate customer, stale debt/excess paydown, attendance, rejected dependency, integrity). It is not an approval queue and never changes the original record. With registerId the caller needs that register's POS permissions; without it tenant-wide orders.read. No customer name or phone is included.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            uuidQueryParameter("registerId", "Restrict to one register (POS till view)."),
            enumQueryParameter(
              "kind",
              [
                "stock_shortfall",
                "voucher",
                "customer_duplicate",
                "customer_debt",
                "attendance",
                "dependency",
                "sync_integrity",
              ],
              undefined,
              "Restrict to one conflict kind.",
            ),
            enumQueryParameter(
              "status",
              ["open", "informational"],
              undefined,
              "Restrict to one status.",
            ),
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Conflicts, newest first, with open/informational counts.",
              "#/components/schemas/ListPosSyncConflictsResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/pos/sales": {
        post: {
          operationId: "createPosSale",
          tags: ["pos"],
          summary: "Atomically complete a cash POS sale.",
          description:
            "Creates one canonical POS Order, captured cash Payment, full Fulfillment, and inventory " +
            "issue in one transaction. Currency, branch, and location are derived from the Register. " +
            "A stale expectedTotalMinor returns PRICE_CHANGED before mutation. One Idempotency-Key " +
            "protects the complete sale intent.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Register, expected total, received cash, and variant quantities.",
            "#/components/schemas/CreatePosSaleRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The completed atomic sale and its canonical components.",
              "#/components/schemas/CreatePosSaleResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/devices": {
        post: {
          operationId: "enrollPosDevice",
          tags: ["pos"],
          summary: "Enroll and activate an offline-capable POS device.",
          description:
            "An authorized human binds a locally generated Ed25519 public key and installation to one tenant register. Private keys are never accepted.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Device identity and public key.",
            "#/components/schemas/EnrollPosDeviceRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The active device credential.",
              "#/components/schemas/PosDeviceResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/devices/{deviceId}/credentials": {
        post: {
          operationId: "rotatePosDeviceCredential",
          tags: ["pos"],
          summary: "Rotate an active POS device public key.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "deviceId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Replacement public key and register authorization context.",
            "#/components/schemas/RotatePosDeviceCredentialRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The replacement credential.",
              "#/components/schemas/PosDeviceResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/devices/{deviceId}/revoke": {
        post: {
          operationId: "revokePosDevice",
          tags: ["pos"],
          summary: "Revoke a POS device and its current credential.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "deviceId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody(
            "Revocation reason and register authorization context.",
            "#/components/schemas/RevokePosDeviceRequest",
          ),
          responses: {
            "200": jsonResponse("The revoked device.", "#/components/schemas/PosDeviceResponse"),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-bootstrap": {
        post: {
          operationId: "createOfflineBootstrap",
          tags: ["pos"],
          summary: "Issue a bounded immutable offline grant and complete catalog snapshot.",
          description:
            "Requires a normal authorized human session. No policy means offline selling is disabled. At most one device may hold active authority per inventory location.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Enrolled device and register.",
            "#/components/schemas/OfflineBootstrapRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The grant and exact price snapshot.",
              "#/components/schemas/OfflineBootstrapResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-customers": {
        post: {
          operationId: "ingestOfflineCustomer",
          tags: ["pos"],
          summary: "Ingest a new customer captured offline (name + phone).",
          description:
            "Device-authenticated (ADR-042 §8). The phone must be E.164. The till's localCustomerId becomes the customer id. When another customer already has the phone, duplicateOfCustomerId is set; records are never merged. Idempotency-Key must equal command.syncCommandId; an exact replay returns the original result.",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed offline customer command.",
            "#/components/schemas/IngestOfflineCustomerRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The created customer.",
              "#/components/schemas/IngestOfflineCustomerResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-sale-holds": {
        post: {
          operationId: "ingestOfflineSaleHold",
          tags: ["pos"],
          summary: "Record a terminal hold for an offline sale whose new customer was rejected.",
          description:
            "Device-authenticated (ADR-042 §4.6). Carries the original signed sale and a signed hold naming its SHA-256 fingerprint. The server verifies both signatures, the grant binding and window, that the ordinal is unused and that the customer the sale depends on does not exist, then records the ordinal as held_for_reconciliation: no order, payment, debt or customer link is created, the sale is not voided, and its units stay reserved so the stock grant can close. Idempotency-Key must equal command.syncCommandId; an exact replay returns the original receipt; a different hold or sale for the same ordinal is refused (409).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed hold plus the original signed sale.",
            "#/components/schemas/IngestOfflineSaleHoldRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The terminal hold receipt.",
              "#/components/schemas/IngestOfflineSaleHoldResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/override-password": {
        put: {
          operationId: "setPosOverridePassword",
          tags: ["pos"],
          summary: "Set or change your own POS override password.",
          description:
            "ADR-042 D-6. Only accounts holding promotions.manage or payments.refund. The caller re-enters their POS username and PIN (same lockout as sign-in). At least 10 characters, must not contain the username or PIN, and not a common password (422). Sealed server-side; never returned.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Re-authentication and the new password.",
            "#/components/schemas/SetPosOverridePasswordRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The new verifier version.",
              "#/components/schemas/PosOverridePasswordResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500, 503),
          },
        },
      },
      "/api/v1/pos/offline-pin-enrollments": {
        post: {
          operationId: "enrollOfflinePin",
          tags: ["pos"],
          summary: "Enrol your own offline PIN on one POS device (no PIN is sent).",
          description:
            "Offline PIN v2. The authenticated caller enrols themselves on an active device assigned to the register; requires the register's seller permissions. The request carries no PIN: the till derives and seals the device-bound verifier in its main process. Supersedes the caller's previous enrollment on that device (new verifierVersion). Idempotent per Idempotency-Key.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Device and register.",
            "#/components/schemas/EnrollOfflinePinRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The new enrollment (no secret).",
              "#/components/schemas/EnrollOfflinePinResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-pin-enrollments/revoke": {
        post: {
          operationId: "revokeOfflinePinEnrollments",
          tags: ["pos"],
          summary: "Revoke offline PIN enrollments.",
          description:
            "Your own with seller access; anyone's or a whole device's with tenant-wide staff.manage. Effective at the device's next online bootstrap and at the latest when its current lease ends.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Filter and reason.",
            "#/components/schemas/RevokeOfflinePinEnrollmentsRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Number of enrollments revoked.",
              "#/components/schemas/RevokeOfflinePinEnrollmentsResponse",
            ),
            ...errorResponses(400, 401, 403, 409, 422, 500),
          },
        },
      },
      "/api/v1/staff/{membershipId}/override-password": {
        delete: {
          operationId: "clearStaffOverridePassword",
          tags: ["staff"],
          summary: "Clear a staff member's POS override password.",
          description:
            "Requires tenant-wide staff.manage and Idempotency-Key. The password is never read or set by an admin.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "membershipId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: jsonRequestBody("Empty object.", "#/components/schemas/EmptyObject"),
          responses: {
            "200": jsonResponse(
              "Cleared; verifier version bumped.",
              "#/components/schemas/PosOverridePasswordResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/{promotionId}/channel-policies": {
        get: {
          operationId: "getPromotionChannelPolicies",
          tags: ["promotions"],
          summary: "Per-channel limits and POS offline terms of a voucher.",
          description: "Requires a tenant-wide promotions.read grant.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Channel policies and code limits.",
              "#/components/schemas/PromotionChannelPoliciesResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 500),
          },
        },
      },
      "/api/v1/promotions/{promotionId}/channel-policies/{channel}": {
        put: {
          operationId: "upsertPromotionChannelPolicy",
          tags: ["promotions"],
          summary: "Set a voucher's limit and (POS only) offline terms for one channel.",
          description:
            "ADR-042 §5. Website and POS counters are independent. Offline is offered only with a finite usage limit, a per-grant quota and both owner discount caps (D-7). Narrowing offline authority bumps the policy version so outstanding till grants become exceptions. A limit below redeemed + reserved is a 409.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "promotionId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "channel",
              in: "path",
              required: true,
              schema: { type: "string", enum: ["pos", "online"] },
            },
          ],
          requestBody: jsonRequestBody(
            "Channel policy.",
            "#/components/schemas/UpsertPromotionChannelPolicyRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Updated channel policies.",
              "#/components/schemas/PromotionChannelPoliciesResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/codes/{codeId}/channel-limits/{channel}": {
        put: {
          operationId: "upsertPromotionCodeChannelLimit",
          tags: ["promotions"],
          summary: "Set a code's own usage limit for one channel.",
          description: "Requires tenant-wide promotions.manage and Idempotency-Key.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            idempotencyKeyHeaderParameter,
            {
              name: "codeId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
            {
              name: "channel",
              in: "path",
              required: true,
              schema: { type: "string", enum: ["pos", "online"] },
            },
          ],
          requestBody: jsonRequestBody(
            "Code channel limit.",
            "#/components/schemas/UpsertPromotionCodeChannelLimitRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Updated channel policies.",
              "#/components/schemas/PromotionChannelPoliciesResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/promotions/offline-exceptions": {
        get: {
          operationId: "listOfflineVoucherExceptions",
          tags: ["promotions"],
          summary: "Offline voucher discounts honoured without a valid reservation.",
          description:
            "ADR-042 D-2 report. The sale stood at the price paid; no task or approval is created. Requires promotions.read.",
          security: accountSecurity,
          parameters: [
            tenantHeaderParameter,
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: 200 },
            },
            {
              name: "offset",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 0 },
            },
          ],
          responses: {
            "200": jsonResponse(
              "Exceptions, newest first.",
              "#/components/schemas/OfflineVoucherExceptionListResponse",
            ),
            ...errorResponses(400, 401, 403, 500),
          },
        },
      },
      "/api/v1/pos/offline-sales": {
        post: {
          operationId: "ingestOfflineSale",
          tags: ["pos"],
          summary: "Ingest a cash sale already accepted offline.",
          description:
            "Device-authenticated ingestion verifies canonical Ed25519 intent and historical grant prices. It returns synced when stock can be issued, otherwise persists the order/payment and a governed reconciliation. Idempotency records are retained indefinitely (minimum guaranteed queue window: 365 days).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed immutable offline sale command.",
            "#/components/schemas/IngestOfflineSaleRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Canonical ingestion result.",
              "#/components/schemas/IngestOfflineSaleResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-customer-payments": {
        post: {
          operationId: "ingestOfflineCustomerPayment",
          tags: ["pos"],
          summary: "Ingest a customer installment paydown already accepted offline.",
          description:
            "Device-authenticated ingestion verifies canonical Ed25519 intent and the grant binding, then applies the paydown idempotently against the customer's outstanding balance. Idempotency records are retained indefinitely (minimum guaranteed queue window: 365 days).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed immutable offline customer payment command.",
            "#/components/schemas/IngestOfflineCustomerPaymentRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Canonical payment ingestion result.",
              "#/components/schemas/IngestOfflineCustomerPaymentResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-attendance": {
        post: {
          operationId: "ingestOfflineAttendance",
          tags: ["pos"],
          summary: "Ingest an attendance clock event already captured offline.",
          description:
            "Device-authenticated ingestion verifies canonical Ed25519 intent, the grant binding, and acceptedAt/eventAt skew, then appends an immutable, provisional clock event idempotently keyed to syncCommandId. The event is received as pending-policy; it is never payroll-final and never mutates attendance entries. Idempotency records are retained indefinitely (minimum guaranteed queue window: 365 days).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed immutable offline attendance command.",
            "#/components/schemas/IngestOfflineAttendanceRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Canonical attendance ingestion receipt.",
              "#/components/schemas/IngestOfflineAttendanceResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-intents": {
        post: {
          operationId: "ingestOfflineIntent",
          tags: ["pos"],
          summary: "Ingest an operation intent captured offline and dispose of it automatically.",
          description:
            "Device-authenticated ingestion verifies canonical Ed25519 intent, the grant binding and acceptedAt window, the register's opt-in list of offline intent operations, and dependency ordering, then, in the same transaction, automatically disposes of it: a typed server handler applies the authorized effect under the register's handler policy (applied), or the command is rejected, marked needs_reconciliation (conflict with canonical state; no side effect) or blocked_policy (no approved handler policy; fails closed). There is no human approval step and no pending state. The immutable command and its disposition are appended idempotently keyed to syncCommandId; an exact replay returns the original disposition and never repeats an effect. Idempotency records are retained indefinitely (minimum guaranteed queue window: 365 days).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed immutable offline operation intent.",
            "#/components/schemas/IngestOfflineIntentRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Provisional intent receipt (pending review).",
              "#/components/schemas/IngestOfflineIntentResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-return-grants": {
        post: {
          operationId: "issueOfflineReturnGrant",
          tags: ["pos"],
          summary: "Issue a bounded per-order offline return grant.",
          description:
            "Requires a normal authorized human session. Freezes server-authoritative return eligibility (per-line eligible quantities and the net-basis refund ceiling) into an immutable, device/register-bound, short-window grant so the till can offer only pre-authorized return lines/amounts while offline. Refusing a non-returnable order.",
          security: accountSecurity,
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Enrolled device, register, and the original order.",
            "#/components/schemas/IssueOfflineReturnGrantRequest",
          ),
          responses: {
            "200": jsonResponse(
              "The bounded return grant and frozen eligibility.",
              "#/components/schemas/OfflineReturnGrantResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
      "/api/v1/pos/offline-returns": {
        post: {
          operationId: "ingestOfflineReturn",
          tags: ["pos"],
          summary: "Ingest a merchandise return already accepted offline.",
          description:
            "Device-authenticated ingestion verifies canonical Ed25519 intent and the return grant binding, asserts each line is within the grant's frozen eligibility, then recomputes the NET refund server-side and records a canonical Return with a PENDING (withheld) refund — settlement never occurs offline and canonical stock is never posted at ingestion. Eligibility drift or a revoked device yields needs_reconciliation. Idempotency records are retained indefinitely (minimum guaranteed queue window: 365 days).",
          security: [],
          parameters: [tenantHeaderParameter, idempotencyKeyHeaderParameter],
          requestBody: jsonRequestBody(
            "Signed immutable offline return command.",
            "#/components/schemas/IngestOfflineReturnRequest",
          ),
          responses: {
            "200": jsonResponse(
              "Canonical return ingestion result with withheld refund.",
              "#/components/schemas/IngestOfflineReturnResponse",
            ),
            ...errorResponses(400, 401, 403, 404, 409, 422, 500),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        accountToken: {
          type: "http",
          scheme: "bearer",
          description:
            "Bearer credential from POST /api/v1/auth/login (Admin Mobile) or POST /api/v1/pos/auth/login (tills).",
        },
      },
      parameters: {
        TenantIdHeader: {
          name: "X-Tenant-Id",
          in: "header",
          required: true,
          description: "The tenant the request operates within.",
          schema: { type: "string", format: "uuid" },
        },
        IdempotencyKeyHeader: {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          description:
            "Caller-stable idempotency key for the write. A replay with the same key and body is not " +
            "applied twice; the same key with a different body is rejected with a 409.",
          schema: { type: "string", minLength: 1, maxLength: 200 },
        },
      },
      responses: {
        Error400: jsonResponse("Invalid request.", "#/components/schemas/ApiError"),
        Error401: jsonResponse("Authentication is required.", "#/components/schemas/ApiError"),
        Error403: jsonResponse("The operation is not permitted.", "#/components/schemas/ApiError"),
        Error404: jsonResponse("The resource was not found.", "#/components/schemas/ApiError"),
        Error409: jsonResponse(
          "The request conflicts with current state.",
          "#/components/schemas/ApiError",
        ),
        Error413: jsonResponse(
          "The export exceeds the maximum row count.",
          "#/components/schemas/ApiError",
        ),
        Error422: jsonResponse(
          "The request was semantically rejected.",
          "#/components/schemas/ApiError",
        ),
        Error429: jsonResponse(
          "Too many attempts; try again later.",
          "#/components/schemas/ApiError",
        ),
        Error500: jsonResponse("An unexpected error occurred.", "#/components/schemas/ApiError"),
        Error503: jsonResponse(
          "The service is not available here.",
          "#/components/schemas/ApiError",
        ),
      },
      schemas: {
        Supplier: jsonSchema(SupplierSchema),
        SupplierSummary: jsonSchema(SupplierSummarySchema),
        CreateSupplierRequest: jsonSchema(CreateSupplierRequestSchema),
        UpdateSupplierRequest: jsonSchema(UpdateSupplierRequestSchema),
        SupplierListResponse: jsonSchema(SupplierListResponseSchema),
        SupplierReceipt: jsonSchema(SupplierReceiptSchema),
        SupplierReceiptsResponse: jsonSchema(SupplierReceiptsResponseSchema),
        RecordSupplierPurchaseRequest: jsonSchema(RecordSupplierPurchaseRequestSchema),
        SupplierPurchase: jsonSchema(SupplierPurchaseSchema),
        SupplierPurchasesResponse: jsonSchema(SupplierPurchasesResponseSchema),
        SupplierPurchaseItemsResponse: jsonSchema(SupplierPurchaseItemsResponseSchema),
        RecordSupplierPaymentRequest: jsonSchema(RecordSupplierPaymentRequestSchema),
        SupplierPayment: jsonSchema(SupplierPaymentSchema),
        SupplierPaymentsResponse: jsonSchema(SupplierPaymentsResponseSchema),
        SupplierDuesResponse: jsonSchema(SupplierDuesResponseSchema),
        CreateSupplierReminderRequest: jsonSchema(CreateSupplierReminderRequestSchema),
        UpdateSupplierReminderRequest: jsonSchema(UpdateSupplierReminderRequestSchema),
        SupplierReminder: jsonSchema(SupplierReminderSchema),
        SupplierRemindersResponse: jsonSchema(SupplierRemindersResponseSchema),
        DeleteSupplierReminderResponse: jsonSchema(DeleteSupplierReminderResponseSchema),

        StaffSummary: jsonSchema(StaffSummarySchema),
        StaffDetail: jsonSchema(StaffDetailSchema),
        StaffListResponse: jsonSchema(StaffListResponseSchema),
        EligibleIdentity: jsonSchema(EligibleIdentitySchema),
        EligibleIdentitiesResponse: jsonSchema(EligibleIdentitiesResponseSchema),
        AssignableStaffRole: jsonSchema(AssignableStaffRoleSchema),
        AssignableStaffRolesResponse: jsonSchema(AssignableStaffRolesResponseSchema),
        AssignableStaffScopeTarget: jsonSchema(AssignableStaffScopeTargetSchema),
        AssignableStaffScope: jsonSchema(AssignableStaffScopeSchema),
        AssignableStaffScopesResponse: jsonSchema(AssignableStaffScopesResponseSchema),
        CreateStaffRequest: jsonSchema(CreateStaffRequestSchema),
        CreateStaffWithoutLoginRequest: jsonSchema(CreateStaffWithoutLoginRequestSchema),
        PayrollCycleSettings: jsonSchema(PayrollCycleSettingsSchema),
        PayrollDue: jsonSchema(PayrollDueSchema),
        MarkPayrollPaidRequest: jsonSchema(MarkPayrollPaidRequestSchema),
        UpdateStaffStatusRequest: jsonSchema(UpdateStaffStatusRequestSchema),
        UpdateStaffProfileRequest: jsonSchema(UpdateStaffProfileRequestSchema),
        DeleteStaffRequest: jsonSchema(DeleteStaffRequestSchema),
        DeleteStaffResponse: jsonSchema(DeleteStaffResponseSchema),
        AssignStaffRoleRequest: jsonSchema(AssignStaffRoleRequestSchema),
        UnassignStaffRoleRequest: jsonSchema(UnassignStaffRoleRequestSchema),

        CreateReturnRequest: jsonSchema(CreateReturnRequestSchema),
        SettleRefundRequest: jsonSchema(SettleRefundRequestSchema),
        ReturnDetailResponse: jsonSchema(ReturnDetailResponseSchema),
        ReturnEligibilityResponse: jsonSchema(ReturnEligibilityResponseSchema),
        ReturnHistoryResponse: jsonSchema(ReturnHistoryResponseSchema),

        CheckoutRequest: jsonSchema(CheckoutRequestSchema),
        CheckoutResult: jsonSchema(CheckoutResultSchema),
        StorefrontQuoteRequest: jsonSchema(StorefrontQuoteRequestSchema),
        PosQuoteRequest: jsonSchema(PosQuoteRequestSchema),
        PricingBreakdown: jsonSchema(PricingBreakdownSchema),
        PromotionListResponse: jsonSchema(PromotionListResponseSchema),
        PromotionDetail: jsonSchema(PromotionDetailSchema),
        CreatePromotionRequest: jsonSchema(CreatePromotionRequestSchema),
        UpdatePromotionRequest: jsonSchema(UpdatePromotionRequestSchema),
        DeletePromotionResponse: jsonSchema(DeletePromotionResponseSchema),
        SetPromotionStatusRequest: jsonSchema(SetPromotionStatusRequestSchema),
        CreatePromotionCodeRequest: jsonSchema(CreatePromotionCodeRequestSchema),
        SetPromotionCodeStatusRequest: jsonSchema(SetPromotionCodeStatusRequestSchema),
        ReportSummaryResponse: jsonSchema(ReportSummaryResponseSchema),
        SalesReportResponse: jsonSchema(SalesReportResponseSchema),
        ProductsReportResponse: jsonSchema(ProductsReportResponseSchema),
        InventoryReportResponse: jsonSchema(InventoryReportResponseSchema),
        ReturnsReportResponse: jsonSchema(ReturnsReportResponseSchema),
        PromotionsReportResponse: jsonSchema(PromotionsReportResponseSchema),
        SuppliersReportResponse: jsonSchema(SuppliersReportResponseSchema),
        ProfitabilityReportResponse: jsonSchema(ProfitabilityReportResponseSchema),
        ReportInsightsResponse: jsonSchema(ReportInsightsResponseSchema),
        DailySalesReportResponse: jsonSchema(DailySalesReportResponseSchema),
        CashShift: jsonSchema(CashShiftSchema),
        CashShiftReportResponse: jsonSchema(CashShiftReportResponseSchema),
        CurrentCashShiftResponse: jsonSchema(CurrentCashShiftResponseSchema),
        AdvanceStaffListResponse: jsonSchema(AdvanceStaffListResponseSchema),
        OpenCashShiftRequest: jsonSchema(OpenCashShiftRequestSchema),
        CloseCashShiftRequest: jsonSchema(CloseCashShiftRequestSchema),
        RecordCashMovementRequest: jsonSchema(RecordCashMovementRequestSchema),
        ActivityReportResponse: jsonSchema(ActivityReportResponseSchema),
        ExpenseListResponse: jsonSchema(ExpenseListResponseSchema),
        RecordExpenseRequest: jsonSchema(RecordExpenseRequestSchema),
        Expense: jsonSchema(ExpenseSchema),
        VoidExpenseResponse: jsonSchema(VoidExpenseResponseSchema),
        RefuseDeliveryRequest: jsonSchema(RefuseDeliveryRequestSchema),
        SetOrderShipmentRequest: jsonSchema(SetOrderShipmentRequestSchema),
        ReceiveManyRequest: jsonSchema(ReceiveManyRequestSchema),
        ReceiveManyResponse: jsonSchema(ReceiveManyResponseSchema),
        UnstockedVariantsResponse: jsonSchema(UnstockedVariantsResponseSchema),
        ProductDetailListResponse: jsonSchema(ProductDetailListResponseSchema),
        PosApproverListResponse: jsonSchema(PosApproverListResponseSchema),
        AddPosLoginRequest: jsonSchema(AddPosLoginRequestSchema),
        PosApprovalRequest: jsonSchema(PosApprovalRequestSchema),
        PosApprovalResponse: jsonSchema(PosApprovalResponseSchema),
        BackupStatus: jsonSchema(BackupStatusSchema),
        BackupPhotoList: jsonSchema(BackupPhotoListSchema),
        ClockOutAllRequest: jsonSchema(ClockOutAllRequestSchema),
        ClockOutAllResponse: jsonSchema(ClockOutAllResponseSchema),
        ProductLifecycleListResponse: jsonSchema(ProductLifecycleListResponseSchema),
        ProductLifecycleResponse: jsonSchema(ProductLifecycleResponseSchema),
        HealthResponse: jsonSchema(HealthResponseSchema),
        ApiError: jsonSchema(ApiErrorSchema),
        PageInfo: jsonSchema(PageInfoSchema),
        MeTenants: jsonSchema(z.array(MeTenantSchema)),
        InstallationSetup: jsonSchema(InstallationSetupSchema),
        AccountLoginRequest: jsonSchema(AccountLoginRequestSchema),
        AccountLoginResponse: jsonSchema(AccountLoginResponseSchema),
        AccountRecoverRequest: jsonSchema(AccountRecoverRequestSchema),
        PinRecoverRequest: jsonSchema(PinRecoverRequestSchema),
        SignInPinResetRequest: jsonSchema(SignInPinResetRequestSchema),
        OwnerRescueCodeRequest: jsonSchema(OwnerRescueCodeRequestSchema),
        OwnerRescueCode: jsonSchema(OwnerRescueCodeSchema),
        OwnerRescueRequest: jsonSchema(OwnerRescueRequestSchema),
        ChangePasswordRequest: jsonSchema(ChangePasswordRequestSchema),
        CreateRecoveryCodeRequest: jsonSchema(CreateRecoveryCodeRequestSchema),
        RecoveryCode: jsonSchema(RecoveryCodeSchema),
        RegisterPushDeviceRequest: jsonSchema(RegisterPushDeviceRequestSchema),
        UnregisterPushDeviceRequest: jsonSchema(UnregisterPushDeviceRequestSchema),
        PushDeviceResponse: jsonSchema(PushDeviceResponseSchema),
        SetMemberPasswordRequest: jsonSchema(SetMemberPasswordRequestSchema),
        AccountDone: jsonSchema(AccountDoneSchema),
        ShopSetup: jsonSchema(ShopSetupSchema),
        SaveShopSetupStepRequest: jsonSchema(SaveShopSetupStepRequestSchema),
        CompleteShopSetupRequest: jsonSchema(CompleteShopSetupRequestSchema),
        CreateBusinessRequest: jsonSchema(CreateBusinessRequestSchema),
        LicenseStatus: jsonSchema(LicenseStatusSchema),
        ActivateLicenseRequest: jsonSchema(ActivateLicenseRequestSchema),
        CreateBusinessResponse: jsonSchema(CreateBusinessResponseSchema),
        MeContextResponse: jsonSchema(MeContextResponseSchema),
        ProductSummary: jsonSchema(ProductSummarySchema),
        ProductListResponse: jsonSchema(ProductListResponseSchema),
        ProductDetailResponse: jsonSchema(ProductDetailResponseSchema),
        InventoryBalance: jsonSchema(InventoryBalanceSchema),
        InventoryListResponse: jsonSchema(InventoryListResponseSchema),
        ReceiveInventoryRequest: jsonSchema(ReceiveInventoryRequestSchema),
        ReceiveInventoryResponse: jsonSchema(ReceiveInventoryResponseSchema),
        InventoryChannelStateResponse: jsonSchema(InventoryChannelStateResponseSchema),
        InitializeInventoryChannelsRequest: jsonSchema(InitializeInventoryChannelsRequestSchema),
        InitializeInventoryChannelsResponse: jsonSchema(InitializeInventoryChannelsResponseSchema),
        AllocateInventoryChannelsRequest: jsonSchema(AllocateInventoryChannelsRequestSchema),
        AllocateInventoryChannelsResponse: jsonSchema(AllocateInventoryChannelsResponseSchema),
        AdjustInventoryRequest: jsonSchema(AdjustInventoryRequestSchema),
        AdjustInventoryResponse: jsonSchema(AdjustInventoryResponseSchema),
        TransferInventoryRequest: jsonSchema(TransferInventoryRequestSchema),
        TransferInventoryResponse: jsonSchema(TransferInventoryResponseSchema),
        EmptyRequest: { type: "object", additionalProperties: false },
        CreateProductRequest: jsonSchema(CreateProductRequestSchema),
        UpdateProductRequest: jsonSchema(UpdateProductRequestSchema),
        SetProductStatusRequest: jsonSchema(SetProductStatusRequestSchema),
        ProductWriteResponse: jsonSchema(ProductWriteResponseSchema),
        ProductUpdatedResponse: jsonSchema(ProductUpdatedResponseSchema),
        PublishProductResponse: jsonSchema(PublishProductResponseSchema),
        UnpublishProductResponse: jsonSchema(UnpublishProductResponseSchema),
        CreateVariantRequest: jsonSchema(CreateVariantRequestSchema),
        SetVariantOptionsRequest: jsonSchema(SetVariantOptionsRequestSchema),
        SetVariantOptionsResponse: jsonSchema(SetVariantOptionsResponseSchema),
        UpdateOptionValuesRequest: jsonSchema(UpdateOptionValuesRequestSchema),
        UpdateOptionValuesResponse: jsonSchema(UpdateOptionValuesResponseSchema),
        CategoryListResponse: jsonSchema(CategoryListResponseSchema),
        CreateCategoryRequest: jsonSchema(CreateCategoryRequestSchema),
        UpdateCategoryRequest: jsonSchema(UpdateCategoryRequestSchema),
        SetCategoryStatusRequest: jsonSchema(SetCategoryStatusRequestSchema),
        CategoryWriteResponse: jsonSchema(CategoryWriteResponseSchema),
        CategoryUpdatedResponse: jsonSchema(CategoryUpdatedResponseSchema),
        SetProductCategoriesRequest: jsonSchema(SetProductCategoriesRequestSchema),
        SetProductCategoriesResponse: jsonSchema(SetProductCategoriesResponseSchema),
        PublicCategoryListResponse: jsonSchema(PublicCategoryListResponseSchema),
        VendorListResponse: jsonSchema(VendorListResponseSchema),
        CreateVendorRequest: jsonSchema(CreateVendorRequestSchema),
        UpdateVendorRequest: jsonSchema(UpdateVendorRequestSchema),
        SetVendorStatusRequest: jsonSchema(SetVendorStatusRequestSchema),
        VendorWriteResponse: jsonSchema(VendorWriteResponseSchema),
        VendorUpdatedResponse: jsonSchema(VendorUpdatedResponseSchema),
        SetProductVendorRequest: jsonSchema(SetProductVendorRequestSchema),
        SetProductVendorResponse: jsonSchema(SetProductVendorResponseSchema),
        PublicVendorListResponse: jsonSchema(PublicVendorListResponseSchema),
        SetCategorySizeGuideRequest: jsonSchema(SetCategorySizeGuideRequestSchema),
        SetCategorySizeGuideResponse: jsonSchema(SetCategorySizeGuideResponseSchema),
        PublicBestSellersResponse: jsonSchema(PublicBestSellersResponseSchema),
        StorefrontSubscribeRequest: jsonSchema(StorefrontSubscribeRequestSchema),
        StorefrontSubscribeResponse: jsonSchema(StorefrontSubscribeResponseSchema),
        SubscriberListResponse: jsonSchema(SubscriberListResponseSchema),
        RemoveSubscriberResponse: jsonSchema(RemoveSubscriberResponseSchema),
        StorefrontTrackOrderRequest: jsonSchema(StorefrontTrackOrderRequestSchema),
        StorefrontTrackedOrder: jsonSchema(StorefrontTrackedOrderSchema),
        StorefrontReturnPolicy: jsonSchema(StorefrontReturnPolicySchema),
        StorefrontSite: jsonSchema(StorefrontSiteSchema),
        StorefrontReturnRequest: jsonSchema(StorefrontReturnRequestSchema),
        StorefrontReturnRequestResponse: jsonSchema(StorefrontReturnRequestResponseSchema),
        ReturnRequest: jsonSchema(ReturnRequestSchema),
        ReturnRequestListResponse: jsonSchema(ReturnRequestListResponseSchema),
        UpdateReturnRequestStatus: jsonSchema(UpdateReturnRequestStatusSchema),
        CreateVariantResponse: jsonSchema(CreateVariantResponseSchema),
        SetVariantPriceRequest: jsonSchema(SetVariantPriceRequestSchema),
        SetVariantPriceResponse: jsonSchema(SetVariantPriceResponseSchema),
        SetVariantCostRequest: jsonSchema(SetVariantCostRequestSchema),
        SetVariantCostResponse: jsonSchema(SetVariantCostResponseSchema),
        CreateMediaUploadIntentRequest: jsonSchema(CreateMediaUploadIntentRequestSchema),
        MediaUploadIntentResponse: jsonSchema(MediaUploadIntentResponseSchema),
        RegisterProductMediaRequest: jsonSchema(RegisterProductMediaRequestSchema),
        RegisterProductMediaResponse: jsonSchema(RegisterProductMediaResponseSchema),
        ArchiveProductMediaResponse: jsonSchema(ArchiveProductMediaResponseSchema),
        PublicProductListResponse: jsonSchema(PublicProductListResponseSchema),
        PublicProductDetailResponse: jsonSchema(PublicProductDetailResponseSchema),
        CollectionListResponse: jsonSchema(CollectionListResponseSchema),
        CollectionDetailResponse: jsonSchema(CollectionDetailResponseSchema),
        CreateCollectionRequest: jsonSchema(CreateCollectionRequestSchema),
        UpdateCollectionRequest: jsonSchema(UpdateCollectionRequestSchema),
        SetCollectionStatusRequest: jsonSchema(SetCollectionStatusRequestSchema),
        SetCollectionProductsRequest: jsonSchema(SetCollectionProductsRequestSchema),
        CollectionWriteResponse: jsonSchema(CollectionWriteResponseSchema),
        CollectionUpdatedResponse: jsonSchema(CollectionUpdatedResponseSchema),
        SetCollectionProductsResponse: jsonSchema(SetCollectionProductsResponseSchema),
        Sale: jsonSchema(SaleSchema),
        SaleListResponse: jsonSchema(SaleListResponseSchema),
        CreateSaleRequest: jsonSchema(CreateSaleRequestSchema),
        UpdateSaleRequest: jsonSchema(UpdateSaleRequestSchema),
        SetSaleStatusRequest: jsonSchema(SetSaleStatusRequestSchema),
        DeleteSaleResponse: jsonSchema(DeleteSaleResponseSchema),
        StorefrontContent: jsonSchema(StorefrontContentSchema),
        UpdateStorefrontContentRequest: jsonSchema(UpdateStorefrontContentRequestSchema),
        CreateStorefrontHeroImageIntentRequest: jsonSchema(
          CreateStorefrontHeroImageIntentRequestSchema,
        ),
        StorefrontHeroImageIntent: jsonSchema(StorefrontHeroImageIntentSchema),
        PublicStorefrontContent: jsonSchema(PublicStorefrontContentSchema),
        StorefrontSiteText: jsonSchema(StorefrontSiteTextSchema),
        CreateCatalogImageIntentRequest: jsonSchema(CreateCatalogImageIntentRequestSchema),
        CatalogImageIntent: jsonSchema(CatalogImageIntentSchema),
        SetCatalogImageRequest: jsonSchema(SetCatalogImageRequestSchema),
        SetCollectionImageResponse: jsonSchema(SetCollectionImageResponseSchema),
        SetCategoryImageResponse: jsonSchema(SetCategoryImageResponseSchema),
        ProductMediaListResponse: jsonSchema(ProductMediaListResponseSchema),
        UpdateProductMediaRequest: jsonSchema(UpdateProductMediaRequestSchema),
        UpdateProductMediaResponse: jsonSchema(UpdateProductMediaResponseSchema),
        ReorderProductMediaRequest: jsonSchema(ReorderProductMediaRequestSchema),
        ReorderProductMediaResponse: jsonSchema(ReorderProductMediaResponseSchema),
        UpdateStorefrontSiteTextRequest: jsonSchema(UpdateStorefrontSiteTextRequestSchema),
        PublicStorefrontSiteText: jsonSchema(PublicStorefrontSiteTextSchema),
        StorefrontTranslationListResponse: jsonSchema(StorefrontTranslationListResponseSchema),
        UpdateStorefrontTranslationRequest: jsonSchema(UpdateStorefrontTranslationRequestSchema),
        UpdateStorefrontTranslationResponse: jsonSchema(UpdateStorefrontTranslationResponseSchema),
        PublicStorefrontTranslations: jsonSchema(PublicStorefrontTranslationsSchema),
        PublicCollectionListResponse: jsonSchema(PublicCollectionListResponseSchema),
        PublicCollectionDetailResponse: jsonSchema(PublicCollectionDetailResponseSchema),
        OrderSummary: jsonSchema(OrderSummarySchema),
        OrderListResponse: jsonSchema(OrderListResponseSchema),
        OrderDetailResponse: jsonSchema(OrderDetailResponseSchema),
        FulfillOrderRequest: jsonSchema(FulfillOrderRequestSchema),
        CancelOrderRequest: jsonSchema(CancelOrderRequestSchema),
        CollectOrderPaymentRequest: jsonSchema(CollectOrderPaymentRequestSchema),
        ConfirmOrderRequest: jsonSchema(ConfirmOrderRequestSchema),
        PosContextResponse: jsonSchema(PosContextResponseSchema),
        PosAvailabilityResponse: jsonSchema(PosAvailabilityResponseSchema),
        ListPosSyncConflictsResponse: jsonSchema(ListPosSyncConflictsResponseSchema),
        CreatePosSaleRequest: jsonSchema(CreatePosSaleRequestSchema),
        CreatePosSaleResponse: jsonSchema(CreatePosSaleResponseSchema),
        EnrollPosDeviceRequest: jsonSchema(EnrollPosDeviceRequestSchema),
        PosDeviceResponse: jsonSchema(PosDeviceResponseSchema),
        RotatePosDeviceCredentialRequest: jsonSchema(RotatePosDeviceCredentialRequestSchema),
        RevokePosDeviceRequest: jsonSchema(RevokePosDeviceRequestSchema),
        OfflineBootstrapRequest: jsonSchema(OfflineBootstrapRequestSchema),
        OfflineBootstrapResponse: jsonSchema(OfflineBootstrapResponseSchema),
        IngestOfflineSaleRequest: jsonSchema(IngestOfflineSaleRequestSchema),
        EmptyObject: { type: "object", additionalProperties: false },
        IngestOfflineCustomerRequest: jsonSchema(IngestOfflineCustomerRequestSchema),
        IngestOfflineCustomerResponse: jsonSchema(IngestOfflineCustomerResponseSchema),
        IngestOfflineSaleHoldRequest: jsonSchema(IngestOfflineSaleHoldRequestSchema),
        IngestOfflineSaleHoldResponse: jsonSchema(IngestOfflineSaleHoldResponseSchema),
        SetPosOverridePasswordRequest: jsonSchema(SetPosOverridePasswordRequestSchema),
        PosOverridePasswordResponse: jsonSchema(PosOverridePasswordResponseSchema),
        EnrollOfflinePinRequest: jsonSchema(EnrollOfflinePinRequestSchema),
        EnrollOfflinePinResponse: jsonSchema(EnrollOfflinePinResponseSchema),
        RevokeOfflinePinEnrollmentsRequest: jsonSchema(RevokeOfflinePinEnrollmentsRequestSchema),
        RevokeOfflinePinEnrollmentsResponse: jsonSchema(RevokeOfflinePinEnrollmentsResponseSchema),
        PromotionChannelPoliciesResponse: jsonSchema(PromotionChannelPoliciesResponseSchema),
        UpsertPromotionChannelPolicyRequest: jsonSchema(UpsertPromotionChannelPolicyRequestSchema),
        UpsertPromotionCodeChannelLimitRequest: jsonSchema(
          UpsertPromotionCodeChannelLimitRequestSchema,
        ),
        OfflineVoucherExceptionListResponse: jsonSchema(OfflineVoucherExceptionListResponseSchema),
        IngestOfflineSaleResponse: jsonSchema(IngestOfflineSaleResponseSchema),
        IngestOfflineCustomerPaymentRequest: jsonSchema(IngestOfflineCustomerPaymentRequestSchema),
        IngestOfflineCustomerPaymentResponse: jsonSchema(
          IngestOfflineCustomerPaymentResponseSchema,
        ),
        IngestOfflineAttendanceRequest: jsonSchema(IngestOfflineAttendanceRequestSchema),
        IngestOfflineAttendanceResponse: jsonSchema(IngestOfflineAttendanceResponseSchema),
        IngestOfflineIntentRequest: jsonSchema(IngestOfflineIntentRequestSchema),
        IngestOfflineIntentResponse: jsonSchema(IngestOfflineIntentResponseSchema),
        IssueOfflineReturnGrantRequest: jsonSchema(IssueOfflineReturnGrantRequestSchema),
        OfflineReturnGrantResponse: jsonSchema(OfflineReturnGrantResponseSchema),
        IngestOfflineReturnRequest: jsonSchema(IngestOfflineReturnRequestSchema),
        IngestOfflineReturnResponse: jsonSchema(IngestOfflineReturnResponseSchema),
        SetStaffOfflinePinRequest: jsonSchema(SetStaffOfflinePinRequestSchema),
        SetStaffOfflinePinResponse: jsonSchema(SetStaffOfflinePinResponseSchema),

        BusinessSettings: jsonSchema(BusinessSettingsSchema),
        UpdateBusinessRequest: jsonSchema(UpdateBusinessRequestSchema),
        Brand: jsonSchema(BrandSchema),
        CreateBrandRequest: jsonSchema(CreateBrandRequestSchema),
        UpdateBrandRequest: jsonSchema(UpdateBrandRequestSchema),
        BrandListResponse: jsonSchema(BrandListResponseSchema),
        Branch: jsonSchema(BranchSchema),
        CreateBranchRequest: jsonSchema(CreateBranchRequestSchema),
        UpdateBranchRequest: jsonSchema(UpdateBranchRequestSchema),
        SetBranchBrandsRequest: jsonSchema(SetBranchBrandsRequestSchema),
        BranchListResponse: jsonSchema(BranchListResponseSchema),
        Warehouse: jsonSchema(WarehouseSchema),
        CreateWarehouseRequest: jsonSchema(CreateWarehouseRequestSchema),
        UpdateWarehouseRequest: jsonSchema(UpdateWarehouseRequestSchema),
        WarehouseListResponse: jsonSchema(WarehouseListResponseSchema),
        InventoryLocation: jsonSchema(InventoryLocationSchema),
        CreateInventoryLocationRequest: jsonSchema(CreateInventoryLocationRequestSchema),
        UpdateInventoryLocationRequest: jsonSchema(UpdateInventoryLocationRequestSchema),
        InventoryLocationListResponse: jsonSchema(InventoryLocationListResponseSchema),
        Register: jsonSchema(RegisterSchema),
        CreateRegisterRequest: jsonSchema(CreateRegisterRequestSchema),
        UpdateRegisterRequest: jsonSchema(UpdateRegisterRequestSchema),
        RegisterListResponse: jsonSchema(RegisterListResponseSchema),
        StorefrontSettings: jsonSchema(StorefrontSettingsSchema),
        StorefrontDeliverySettings: jsonSchema(StorefrontDeliverySettingsSchema),
        UpdateStorefrontDeliveryRequest: jsonSchema(UpdateStorefrontDeliveryRequestSchema),
        PublicDeliveryOptions: jsonSchema(PublicDeliveryOptionsSchema),
        UpsertStorefrontSettingsRequest: jsonSchema(UpsertStorefrontSettingsRequestSchema),
        StorefrontSettingsListResponse: jsonSchema(StorefrontSettingsListResponseSchema),
        ReturnSettings: jsonSchema(ReturnSettingsSchema),
        UpdateReturnSettingsRequest: jsonSchema(UpdateReturnSettingsRequestSchema),
        Device: jsonSchema(DeviceSchema),
        DeviceListResponse: jsonSchema(DeviceListResponseSchema),
        RevokeDeviceRequest: jsonSchema(RevokeDeviceRequestSchema),
        AssignDeviceRequest: jsonSchema(AssignDeviceRequestSchema),
      },
    },
  };
}
