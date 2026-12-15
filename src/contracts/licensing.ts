import { z } from "zod";

/**
 * A licence (SDK 0.72; per till computer since SDK 0.82, ADR-048). For a till: its own key. For phones and the
 * website: the shop's, the best key any till has brought.
 */
export const LicenseStatusSchema = z
  .object({
    activated: z.boolean(),
    /** XXXXX-XXXXX-XXXXX-XXXXX: the till computer the key was made for; empty when there is no key. */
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

/** SDK 0.82: a till older than the server supports; it should install its waiting update. */
export const CLIENT_UPGRADE_REQUIRED = "CLIENT_UPGRADE_REQUIRED" as const;
