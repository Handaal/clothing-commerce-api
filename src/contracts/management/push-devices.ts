import { z } from "zod";

/**
 * New-order phone alerts (SDK 0.76). Admin Mobile registers the phone's Expo push token after
 * sign-in and removes it on sign out. Only members who can read orders get alerts.
 */
export const ExpoPushTokenSchema = z
  .string()
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,190}\]$/, "Not an Expo push token.");

export const RegisterPushDeviceRequestSchema = z.object({
  token: ExpoPushTokenSchema,
  platform: z.enum(["ios", "android"]),
  locale: z.enum(["en", "ar"]).optional().default("en"),
});
export type RegisterPushDeviceRequest = z.input<typeof RegisterPushDeviceRequestSchema>;

export const UnregisterPushDeviceRequestSchema = z.object({ token: ExpoPushTokenSchema });
export type UnregisterPushDeviceRequest = z.infer<typeof UnregisterPushDeviceRequestSchema>;

export const PushDeviceResponseSchema = z.object({
  /** True while this phone will get new-order alerts. */
  registered: z.boolean(),
});
export type PushDeviceResponse = z.infer<typeof PushDeviceResponseSchema>;
