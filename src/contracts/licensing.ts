import { z } from "zod";

/** The shop's licence (SDK 0.72): bound to the machine code of the computer the API runs on. */
export const LicenseStatusSchema = z
  .object({
    activated: z.boolean(),
    /** XXXXX-XXXXX-XXXXX-XXXXX: the owner sends this to Shifted to get an activation key. */
    machineCode: z.string(),
    licensedTo: z.string().nullable(),
    /** Null: no end date. */
    expiresAt: z.string().nullable(),
    /** The end date has passed: the shop is read-only until a renewal key is entered. */
    expired: z.boolean(),
    /** Seven days or fewer left. */
    renewSoon: z.boolean(),
    daysLeft: z.number().int().nullable(),
  })
  .strict();
export type LicenseStatus = z.infer<typeof LicenseStatusSchema>;

export const ActivateLicenseRequestSchema = z
  .object({ key: z.string().trim().min(10).max(4000) })
  .strict();
export type ActivateLicenseRequest = z.infer<typeof ActivateLicenseRequestSchema>;

/** Error codes a client may see on any call: show the activation screen, or the read-only banner. */
export const LICENSE_ERROR_CODES = [
  "LICENSE_REQUIRED",
  "LICENSE_EXPIRED",
  "LICENSE_INVALID",
] as const;
