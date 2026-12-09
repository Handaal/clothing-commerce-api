import { z } from "zod";

/**
 * SDK 0.64: which shop this installation's website serves. `site` is null until the first business
 * completes guided shop setup (or while that business or its home brand is inactive).
 */
export const StorefrontSiteSchema = z.object({
  site: z.object({ tenantId: z.uuid(), brandId: z.uuid() }).nullable(),
});
export type StorefrontSite = z.infer<typeof StorefrontSiteSchema>;
