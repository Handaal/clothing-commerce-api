import { z } from "zod";
import {
  BusinessSettingsSchema,
  BrandSchema,
  BranchSchema,
  WarehouseSchema,
  InventoryLocationSchema,
  RegisterSchema,
  ReturnSettingsSchema,
  UpdateBusinessRequestSchema,
} from "./settings";
const name = z.string().trim().min(1).max(200);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const expectedVersion = z.number().int().nonnegative();

/** The five stages both the POS and Admin Mobile show. Stock is added after setup. */
export const ShopSetupStepIdSchema = z.enum(["business", "shop", "tills", "team", "review"]);
export const SHOP_SETUP_MAX_TILLS = 20;

export const ShopSetupSchema = z.object({
  version: z.number().int().nonnegative(),
  business: BusinessSettingsSchema,
  brand: BrandSchema.nullable(),
  shop: BranchSchema.nullable(),
  shopStock: InventoryLocationSchema.nullable(),
  warehouse: WarehouseSchema.nullable(),
  tills: z.array(RegisterSchema),
  returns: ReturnSettingsSchema,
  accounts: z.array(
    z.object({
      membershipId: z.uuid(),
      displayName: z.string(),
      username: z.string().nullable(),
      role: z.enum(["admin", "cashier"]),
      isOwner: z.boolean(),
      canSignInToTill: z.boolean(),
      registerIds: z.array(z.uuid()),
      issue: z.enum(["inactive_identity", "unlinked_identity", "no_usable_till"]).nullable(),
    }),
  ),
  steps: z.array(z.object({ id: ShopSetupStepIdSchema, done: z.boolean() })),
  /** Every account can use a till and an admin can use the first one; the owner still confirms the list. */
  teamReady: z.boolean(),
  readyToFinish: z.boolean(),
  completed: z.boolean(),
  completedAt: z.string().datetime({ offset: true }).nullable(),
});
export const SaveShopSetupStepRequestSchema = z.discriminatedUnion("step", [
  z
    .object({
      expectedVersion,
      step: z.literal("business"),
      profile: UpdateBusinessRequestSchema,
    })
    .strict(),
  z
    .object({
      expectedVersion,
      step: z.literal("shop"),
      brandName: name,
      shopName: name,
      addressLine1: optionalText(200),
      city: optionalText(120),
      contactPhone: optionalText(50),
      stockName: name,
      /** Present only when stock is also kept in a separate warehouse. */
      warehouseName: name.optional(),
      warehouseStockName: name.optional(),
    })
    .strict(),
  z
    .object({
      expectedVersion,
      step: z.literal("tills"),
      /** The whole list, in order. A till left out is taken out of use; one without an id is added. */
      tills: z
        .array(z.object({ id: z.uuid().optional(), name }).strict())
        .min(1)
        .max(SHOP_SETUP_MAX_TILLS),
      receiptFooter: z.string().trim().max(2000),
      returnsEnabled: z.boolean(),
      returnWindowDays: z.number().int().min(0).max(3650),
      manualRefundsEnabled: z.boolean(),
      lowStockThreshold: z.number().int().min(1).max(1000),
    })
    .strict(),
  z.object({ expectedVersion, step: z.literal("team") }).strict(),
]);
export const CompleteShopSetupRequestSchema = z.object({}).strict();
export type ShopSetup = z.infer<typeof ShopSetupSchema>;
export type SaveShopSetupStepRequest = z.infer<typeof SaveShopSetupStepRequestSchema>;
export type ShopSetupStepId = z.infer<typeof ShopSetupStepIdSchema>;
