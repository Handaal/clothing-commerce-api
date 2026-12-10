import { z } from "zod";

import { AccountPasswordSchema, AccountUsernameSchema } from "../accounts";
import { PosPinSchema } from "../pos";

/**
 * One installation serves one business (ADR-045). `new`: nobody has set it up yet; `in_progress`: the
 * business exists and its owner is still setting it up from either app; `completed`: setup never shows again.
 */
export const InstallationPhaseSchema = z.enum(["new", "in_progress", "completed"]);
export const InstallationSetupSchema = z.object({ phase: InstallationPhaseSchema }).strict();

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const CreateBusinessRequestSchema = z
  .object({
    /**
     * The activation key Shifted made for this computer's machine code (SDK 0.72; replaces the setup code).
     * Creating the business also activates the shop with it.
     */
    activationKey: z.string().trim().min(10).max(4000),
    businessName: z.string().trim().min(1).max(200),
    legalName: optionalText(200),
    contactPhone: optionalText(50),
    contactEmail: z.union([z.literal(""), z.email().max(254)]).optional(),
    taxIdentifier: optionalText(100),
    currency: z.enum(["EGP", "USD", "EUR", "GBP", "SAR", "AED"]),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, "Choose a valid timezone."),
    locale: z.enum(["en", "ar"]),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    ownerName: z.string().trim().min(1).max(120),
    username: AccountUsernameSchema,
    /** Signs in to Admin Mobile. */
    password: AccountPasswordSchema,
    /** Signs in to the tills. */
    pin: PosPinSchema,
  })
  .strict()
  .refine((value) => !value.password.toLowerCase().includes(value.username), {
    path: ["password"],
    message: "The password must not contain the username.",
  });
export const CreateBusinessResponseSchema = z
  .object({ tenantId: z.uuid(), tenantName: z.string() })
  .strict();
export type InstallationPhase = z.infer<typeof InstallationPhaseSchema>;
export type InstallationSetup = z.infer<typeof InstallationSetupSchema>;
export type CreateBusinessRequest = z.infer<typeof CreateBusinessRequestSchema>;
export type CreateBusinessResponse = z.infer<typeof CreateBusinessResponseSchema>;
