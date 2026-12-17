import { PosApprovalService, createPosApprovalRepository } from "../pos/approvals";
import { BackupService, createBackupRepository } from "../backups/service";
import { createAccountRepository } from "../accounts/repository";
import { AccountService } from "../accounts/service";
import { createServerAuthorizationBoundary } from "../authentication/server-authorization-boundary";
import { CatalogReadService } from "../catalog/catalog-read-service";
import { createPostgresCatalogReadRepository } from "../catalog/postgres-catalog-read-repository";
import { CatalogManagementService } from "../catalog/catalog-management-service";
import { createPostgresCatalogWriteRepository } from "../catalog/postgres-catalog-write-repository";
import { StorefrontCatalogService } from "../catalog/storefront-catalog-service";
import { createPostgresStorefrontCatalogRepository } from "../catalog/storefront-catalog-repository";
import { CollectionManagementService } from "../catalog/collection-management-service";
import { createPostgresCollectionRepository } from "../catalog/collection-repository";
import { StorefrontCollectionService } from "../catalog/storefront-collection-service";
import { createPostgresStorefrontCollectionRepository } from "../catalog/storefront-collection-repository";
import { CategoryService } from "../catalog/category-service";
import { createPostgresCategoryRepository } from "../catalog/category-repository";
import { VendorService } from "../catalog/vendor-service";
import { createPostgresVendorRepository } from "../catalog/vendor-repository";
import { SubscriberService, createPostgresSubscriberRepository } from "../marketing/subscribers";
import {
  AfterPurchaseService,
  createPostgresAfterPurchaseRepository,
} from "../orders/after-purchase";
import {
  readOfflinePinV2Enabled,
  readOfflineCachedVouchersEnabled,
  readPosAuthSigningConfiguration,
} from "../config/auth-environment";
import { readDatabaseConfiguration } from "../database";
import { FulfillmentService } from "../fulfillments";
import { createPostgresFulfillmentRepository } from "../fulfillments";
import { InventoryReadService } from "../inventory/inventory-read-service";
import { createPostgresInventoryReadRepository } from "../inventory/postgres-inventory-read-repository";
import { InventoryService } from "../inventory/inventory-service";
import { createPostgresInventoryRepository } from "../inventory/postgres-inventory-repository";
import { InventoryChannelService } from "../inventory/channel-service";
import { createPostgresInventoryChannelRepository } from "../inventory/postgres-inventory-channel-repository";
import { OrderService } from "../orders";
import { createPostgresOrdersRepository } from "../orders";
import { OrdersReadService } from "../orders/orders-read-service";
import { OnlineOrderOperationsService } from "../orders/online-order-operations-service";
import { CustomersReadService, CustomersArService } from "../customers";
import {
  createPostgresCustomersReadRepository,
  createPostgresCustomersArRepository,
} from "../customers";
import { SuppliersService } from "../suppliers/service";
import { createSuppliersRepository } from "../suppliers/repository";
import { StaffService } from "../staff/service";
import { createStaffRepository } from "../staff/repository";
import { AttendanceService } from "../attendance/service";
import {
  createPostgresPushDeviceRepository,
  PushDeviceService,
} from "../notifications/push-alerts";
import { CashShiftService } from "../cash-shifts/service";
import { createCashShiftRepository } from "../cash-shifts/repository";
import { createAttendanceRepository } from "../attendance/repository";
import { PromotionsService } from "../promotions/service";
import { MerchandisingService } from "../merchandising/service";
import { createMerchandisingRepository } from "../merchandising/repository";
import { createMediaUploadSigner } from "../merchandising/media-storage";
import { createPromotionsRepository } from "../promotions/repository";
import { ReportingService } from "../reporting/service";
import { createReportingRepository } from "../reporting/repository";
import { SettingsService } from "../settings/service";
import { BusinessSetupService } from "../onboarding/service";
import { ShopSetupService } from "../onboarding/shop-setup-service";
import { createBusinessSetupRepository } from "../onboarding/repository";
import { createSettingsRepository } from "../settings/repository";
import { ReturnsService } from "../returns/service";
import { ShopOperationsService } from "../shop-operations/service";
import { createShopOperationsRepository } from "../shop-operations/repository";
import { createReturnsRepository } from "../returns/repository";
import { createPostgresOrdersReadRepository } from "../orders/postgres-orders-read-repository";
import {
  OfflinePosService,
  PosAuthService,
  PosSaleService,
  createPosAuthRepository,
  createPostgresOfflinePosRepository,
  createPostgresPosSaleRepository,
} from "../pos";
import { ManagementContextService } from "./context-service";
import { IdentityMembershipResolver } from "./identity-membership-resolver";
import { createPostgresIdentityMembershipRepository } from "./postgres-identity-membership-repository";
import { createPostgresOrganizationReadRepository } from "./postgres-organization-read-repository";
import { activateLicense, verifyActivationKey } from "../licensing/license";

/**
 * Production composition root for the management API. Creating it validates all server-only configuration
 * once. It wires the identity bootstrap resolver, the tenant authorization context resolver, and every
 * read service. No secret or privileged client escapes this boundary.
 */
export function createManagementApiBoundary(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const databaseConfiguration = readDatabaseConfiguration(environment);
  const posAuthSigningConfiguration = readPosAuthSigningConfiguration(environment);

  // One verifier for tenant requests and for the identity bootstrap (/me/tenants): till tokens and app sessions.
  const { identityVerifier, contextResolver, authorizationService, contextForVerifiedIdentity } =
    createServerAuthorizationBoundary(environment);
  const accountRepository = createAccountRepository(databaseConfiguration);

  const identityMembershipResolver = new IdentityMembershipResolver(
    identityVerifier,
    createPostgresIdentityMembershipRepository(databaseConfiguration),
  );

  const contextService = new ManagementContextService(
    createPostgresOrganizationReadRepository(databaseConfiguration),
  );

  const catalogReadService = new CatalogReadService(
    createPostgresCatalogReadRepository(databaseConfiguration),
  );

  // The Phase 2J catalog WRITE surface. It authorizes catalog.author / catalog.publish against the
  // target product's brand before any privileged database access.
  // One Storage signer for every server-chosen media destination (product media + storefront hero).
  // It returns null when Storage is unreachable, which the contract models as uploadUrl: null.
  const mediaUploadSigner = createMediaUploadSigner(environment);
  const catalogManagementService = new CatalogManagementService(
    authorizationService,
    createPostgresCatalogWriteRepository(databaseConfiguration),
    mediaUploadSigner,
  );

  // The public Storefront read surface over the DB-enforced published-only boundary.
  const storefrontCatalogService = new StorefrontCatalogService(
    createPostgresStorefrontCatalogRepository(databaseConfiguration),
  );

  // Collections: tenant-wide merchandising groupings. The management surface authorizes catalog.author
  // tenant-wide; the public surface reads the DB-enforced published-only collection boundary.
  const collectionManagementService = new CollectionManagementService(
    authorizationService,
    createPostgresCollectionRepository(databaseConfiguration),
  );
  const storefrontCollectionService = new StorefrontCollectionService(
    createPostgresStorefrontCollectionRepository(databaseConfiguration),
  );
  // Categories: tenant-wide taxonomy (catalog.author) plus the published-only public list.
  const categoryService = new CategoryService(
    authorizationService,
    createPostgresCategoryRepository(databaseConfiguration),
  );
  // Vendors (SDK 0.50): the labels the tenant sells, shown as "Brand" (catalog.author + public list).
  const vendorService = new VendorService(
    authorizationService,
    createPostgresVendorRepository(databaseConfiguration),
  );

  // Storefront email sign-ups: public subscribe + management list (orders.read).
  const subscriberService = new SubscriberService(
    createPostgresSubscriberRepository(databaseConfiguration),
  );

  const inventoryReadService = new InventoryReadService(
    createPostgresInventoryReadRepository(databaseConfiguration),
  );

  // The Phase 2G inventory WRITE surface. It authorizes every command against the target inventory
  // location(s) via the shared authorization service before any privileged database access.
  const inventoryService = new InventoryService(
    authorizationService,
    createPostgresInventoryRepository(databaseConfiguration),
  );

  const orderService = new OrderService(
    authorizationService,
    createPostgresOrdersRepository(databaseConfiguration),
  );
  const fulfillmentService = new FulfillmentService(
    authorizationService,
    createPostgresFulfillmentRepository(databaseConfiguration),
  );
  // SDK 0.71: manager approvals at the till (over-limit discounts, returns when the business asks).
  const posApprovalService = new PosApprovalService(
    authorizationService,
    createPostgresPosSaleRepository(databaseConfiguration),
    createPosApprovalRepository(databaseConfiguration),
    // SDK 0.79: a manager may approve with their till PIN (same check and lockout as signing in).
    (username, pin) => posAuthService.reauthenticate(username, pin),
  );
  const returnsService = new ReturnsService(
    authorizationService,
    createReturnsRepository(databaseConfiguration),
    posApprovalService,
  );
  const ordersReadRepository = createPostgresOrdersReadRepository(databaseConfiguration);
  const ordersReadService = new OrdersReadService(
    ordersReadRepository,
    orderService,
    fulfillmentService,
    returnsService,
  );
  // Staff fulfil/cancel of ONLINE orders over the canonical Order + Fulfillment services.
  const onlineOrderOperationsService = new OnlineOrderOperationsService(
    orderService,
    fulfillmentService,
    ordersReadService,
    ordersReadRepository,
  );
  const customersReadService = new CustomersReadService(
    createPostgresCustomersReadRepository(databaseConfiguration),
  );
  const customersArService = new CustomersArService(
    authorizationService,
    createPostgresCustomersArRepository(databaseConfiguration),
  );
  const posSaleService = new PosSaleService(
    authorizationService,
    createPostgresPosSaleRepository(databaseConfiguration),
    createPostgresOrdersRepository(databaseConfiguration),
    posApprovalService,
  );

  // POS-native (pos_pin) authentication: public connected sign-in + admin account management. Dormant
  // (login rejects with a clear config error) when POS_AUTH_SIGNING_KEY is unset.
  const posAuthService = new PosAuthService(
    authorizationService,
    createPosAuthRepository(databaseConfiguration),
    posAuthSigningConfiguration,
    accountRepository,
    contextForVerifiedIdentity,
  );
  const offlinePosService = new OfflinePosService(
    authorizationService,
    createPostgresPosSaleRepository(databaseConfiguration),
    createPostgresOfflinePosRepository(databaseConfiguration),
    null, // retired OFFLINE_PIN_KEK slot (ignored)
    (username, pin) => posAuthService.reauthenticate(username, pin),
    readOfflineCachedVouchersEnabled(environment),
    readOfflinePinV2Enabled(environment),
  );

  return {
    contextResolver,
    shopSetupService: new ShopSetupService(
      authorizationService,
      createSettingsRepository(databaseConfiguration),
    ),
    businessSetupService: new BusinessSetupService(
      createBusinessSetupRepository(databaseConfiguration),
      {
        isValid: (key) => verifyActivationKey(key) !== null,
        activate: (key) => {
          activateLicense(key);
        },
      },
    ),
    accountService: new AccountService(
      authorizationService,
      accountRepository,
      posAuthSigningConfiguration ? new Uint8Array(posAuthSigningConfiguration.signingKey) : null,
    ),
    // SDK 0.76: Admin Mobile phones that get new-order alerts.
    pushDeviceService: new PushDeviceService(
      createPostgresPushDeviceRepository(databaseConfiguration),
    ),
    identityMembershipResolver,
    contextService,
    catalogReadService,
    catalogManagementService,
    storefrontCatalogService,
    collectionManagementService,
    storefrontCollectionService,
    categoryService,
    vendorService,
    subscriberService,
    // Phase 4 after purchase: public tracking + return requests, staff decisions.
    afterPurchaseService: new AfterPurchaseService(
      authorizationService,
      createPostgresAfterPurchaseRepository(databaseConfiguration),
    ),
    inventoryReadService,
    inventoryService,
    // ADR-042 Website/POS channel stock (read + initialize + admin split). Enforcement is not reachable here.
    inventoryChannelService: new InventoryChannelService(
      authorizationService,
      createPostgresInventoryChannelRepository(databaseConfiguration),
    ),
    ordersReadService,
    onlineOrderOperationsService,
    customersReadService,
    customersArService,
    returnsService,
    suppliersService: new SuppliersService(
      authorizationService,
      createSuppliersRepository(databaseConfiguration),
    ),
    staffService: new StaffService(
      authorizationService,
      createStaffRepository(databaseConfiguration),
    ),
    attendanceService: new AttendanceService(
      authorizationService,
      createAttendanceRepository(databaseConfiguration),
    ),
    // Storefront merchandising: catalog sales (promotions.* permissions) and home-page content
    // (catalog.author), plus the public content read.
    merchandisingService: new MerchandisingService(
      authorizationService,
      createMerchandisingRepository(databaseConfiguration),
      mediaUploadSigner,
    ),
    promotionsService: new PromotionsService(
      authorizationService,
      createPromotionsRepository(databaseConfiguration),
    ),
    reportingService: new ReportingService(
      authorizationService,
      createReportingRepository(databaseConfiguration),
    ),
    settingsService: new SettingsService(
      authorizationService,
      createSettingsRepository(databaseConfiguration),
    ),
    posSaleService,
    // Till cash drawer shifts: opening/closing counts and the expected-vs-counted report.
    cashShiftService: new CashShiftService(
      authorizationService,
      createPostgresPosSaleRepository(databaseConfiguration),
      createCashShiftRepository(databaseConfiguration),
    ),
    posApprovalService,
    // SDK 0.79: refused deliveries, courier details, shop expenses, the activity report.
    shopOperationsService: new ShopOperationsService(
      authorizationService,
      createShopOperationsRepository(databaseConfiguration),
      ordersReadService,
    ),
    // SDK 0.71: database backups into the owner's folder (manual + daily, see instrumentation.ts).
    backupService: new BackupService(
      authorizationService,
      createBackupRepository(databaseConfiguration),
    ),
    offlinePosService,
    posAuthService,
  } as const;
}

export type ManagementApiBoundary = ReturnType<typeof createManagementApiBoundary>;

let cachedBoundary: ManagementApiBoundary | undefined;

/**
 * Lazily-memoized production boundary for the route handlers. It is created on first request (not at
 * module load) so configuration is validated in the request runtime, and reused thereafter.
 */
export function getManagementApiBoundary(): ManagementApiBoundary {
  cachedBoundary ??= createManagementApiBoundary();
  return cachedBoundary;
}
