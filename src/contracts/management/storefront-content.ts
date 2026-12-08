import { z } from "zod";

/**
 * Storefront home-page content (management). One document per tenant: the hero (eyebrow, title,
 * subtitle, call-to-action, image) and the curated featured product / collection lists, in display
 * order. This is structured content, not a page-layout editor: the Storefront owns the layout.
 * The hero image lives in the catalog media bucket under "<tenantId>/storefront/" — obtain a destination
 * with the hero-image upload intent, PUT the bytes to its signed URL, then save the bucket/path here.
 * Authorized by catalog.author (tenant-wide), like collections.
 */

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const StorefrontHeroImageSchema = z.object({
  bucket: z.string(),
  path: z.string(),
  altText: z.string().nullable(),
});

// SDK 0.59: how the home hero is laid out. "split" = copy + a featured product (the original design);
// "full_image" = one edge-to-edge image filling the first screen, copy overlaid (optional).
export const StorefrontHeroLayoutSchema = z.enum(["split", "full_image"]);

export const StorefrontHeroSchema = z.object({
  layout: StorefrontHeroLayoutSchema,
  eyebrow: z.string().nullable(),
  title: z.string().nullable(),
  subtitle: z.string().nullable(),
  ctaLabel: z.string().nullable(),
  ctaHref: z.string().nullable(),
  image: StorefrontHeroImageSchema.nullable(),
  /** Optional portrait crop shown on phones for the full-image layout (else `image` is used). */
  mobileImage: StorefrontHeroImageSchema.nullable(),
  // SDK 0.60: the product beside the copy in the split layout. null = picked automatically.
  featuredProductId: z.uuid().nullable().default(null),
  /** Which of that product's photos to show (null = its main photo). */
  featuredMediaId: z.uuid().nullable().default(null),
  /** Text on the product's name tag (null = the product name). */
  featuredLabel: z.string().nullable().default(null),
  /** Show the price on the name tag. */
  featuredShowPrice: z.boolean().default(true),
});

export const StorefrontContentSchema = z.object({
  hero: StorefrontHeroSchema,
  featuredHeading: z.string().nullable(),
  featuredProductIds: z.array(z.uuid()),
  featuredCollectionIds: z.array(z.uuid()),
  // null until the content has been saved once.
  updatedAt: z.string().nullable(),
});

// Internal links ("/catalog", "/collections/summer") or absolute https URLs only.
const CtaHrefSchema = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === "" || v === "/" || /^\/[^/]/.test(v) || /^https:\/\//.test(v), {
    message: "Use an internal path such as /catalog, or an https:// link.",
  });

export const UpdateStorefrontContentRequestSchema = z
  .object({
    hero: z
      .object({
        // Omitted = keep the saved layout (older clients never send it).
        layout: StorefrontHeroLayoutSchema.optional(),
        eyebrow: optionalText(80),
        title: optionalText(160),
        subtitle: optionalText(400),
        ctaLabel: optionalText(40),
        ctaHref: CtaHrefSchema.nullable().optional(),
        image: z
          .object({
            bucket: z.string().min(1).max(100),
            path: z.string().min(1).max(500),
            altText: z.string().trim().max(300).nullable().optional(),
          })
          .strict()
          .nullable()
          .optional(),
        // Omitted = keep the saved phone image; null = remove it.
        mobileImage: z
          .object({
            bucket: z.string().min(1).max(100),
            path: z.string().min(1).max(500),
            altText: z.string().trim().max(300).nullable().optional(),
          })
          .strict()
          .nullable()
          .optional(),
        // SDK 0.60 featured product. Each omitted key = keep the saved value (older clients).
        featuredProductId: z.uuid().nullable().optional(),
        featuredMediaId: z.uuid().nullable().optional(),
        featuredLabel: optionalText(80),
        featuredShowPrice: z.boolean().optional(),
      })
      .strict(),
    featuredHeading: optionalText(120),
    featuredProductIds: z.array(z.uuid()).max(24),
    featuredCollectionIds: z.array(z.uuid()).max(12),
    // SDK 0.68: the `updatedAt` the editor loaded (null = never saved). When sent, a save made from an
    // older copy is refused with 409 STOREFRONT_CONTENT_CHANGED instead of overwriting another app's edit.
    expectedUpdatedAt: z.string().max(40).nullable().optional(),
  })
  .strict();

export const CreateStorefrontHeroImageIntentRequestSchema = z
  .object({
    contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
    fileName: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const StorefrontHeroImageIntentSchema = z.object({
  bucket: z.string(),
  path: z.string(),
  contentType: z.string(),
  uploadUrl: z.string().url().nullable(),
  expiresAt: z.string().nullable(),
});

export type StorefrontHeroImage = z.infer<typeof StorefrontHeroImageSchema>;
export type StorefrontHero = z.infer<typeof StorefrontHeroSchema>;
export type StorefrontHeroLayout = z.infer<typeof StorefrontHeroLayoutSchema>;
export type StorefrontContent = z.infer<typeof StorefrontContentSchema>;
export type UpdateStorefrontContentRequest = z.infer<typeof UpdateStorefrontContentRequestSchema>;
export type CreateStorefrontHeroImageIntentRequest = z.infer<
  typeof CreateStorefrontHeroImageIntentRequestSchema
>;
export type StorefrontHeroImageIntent = z.infer<typeof StorefrontHeroImageIntentSchema>;
