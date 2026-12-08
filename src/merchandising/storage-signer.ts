import { createClient } from "@supabase/supabase-js";

import type { MediaUploadSigner } from "../catalog/catalog-management-service";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

/**
 * Supabase Storage implementation of MediaUploadSigner. It mints a short-lived signed upload URL for a
 * bucket/path that the SERVER already chose and authorized — the caller can never influence the
 * destination. A fresh environment has no media bucket, so a missing one is created here on first use
 * (public read, images only); no deployment step is needed. When Storage is unreachable it returns null,
 * which the contract already models as "storage not configured in this environment" (uploadUrl: null).
 */
export function createSupabaseMediaUploadSigner(configuration: {
  url: string;
  serviceRoleKey: string;
  /** Override for tests only. */
  fetch?: typeof globalThis.fetch;
}): MediaUploadSigner {
  const { storage } = createClient(configuration.url, configuration.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(configuration.fetch ? { global: { fetch: configuration.fetch } } : {}),
  });

  /** Creates the bucket only when it is confirmed absent; existing bucket settings are never changed. */
  async function createMissingBucket(bucket: string): Promise<boolean> {
    const { data, error } = await storage.listBuckets();
    if (error || data.some((existing) => existing.name === bucket)) return false;
    const created = await storage.createBucket(bucket, {
      public: true,
      allowedMimeTypes: IMAGE_TYPES,
    });
    // On failure, another request may have created it first.
    return !created.error || !(await storage.getBucket(bucket)).error;
  }

  return {
    async sign(bucket, path) {
      try {
        let result = await storage.from(bucket).createSignedUploadUrl(path);
        if (result.error && (await createMissingBucket(bucket))) {
          result = await storage.from(bucket).createSignedUploadUrl(path);
        }
        if (result.error || !result.data?.signedUrl) {
          console.error(`[media] Could not sign an upload to "${bucket}".`, result.error?.message);
          return null;
        }
        // Supabase signed upload URLs are valid for two hours.
        return {
          url: result.data.signedUrl,
          expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        };
      } catch {
        console.error(`[media] Storage is unreachable; no upload to "${bucket}" was signed.`);
        return null;
      }
    },
  };
}
