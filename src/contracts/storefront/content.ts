import { z } from "zod";

import { PublicProductSchema } from "./catalog";
import { PublicCollectionSummarySchema } from "./collections";

/**
 * PUBLIC Storefront home-page content. The hero copy/image and the curated featured products and
 * collections, resolved to the same Storefront-safe projections as the catalog and collection reads.
 * Only publicly visible products/collections are ever returned (unpublished picks are skipped), in the
 * curated order. `hero` is null when the tenant has never saved content — the Storefront then falls
 * back to its own defaults.
 */
export const PublicStorefrontHeroSchema = z.object({
  // SDK 0.59. Defaulted so a response from an older API still parses.
  layout: z.enum(["split", "full_image"]).default("split"),
  eyebrow: z.string().nullable(),
  title: z.string().nullable(),
  subtitle: z.string().nullable(),
  ctaLabel: z.string().nullable(),
  ctaHref: z.string().nullable(),
  image: z
    .object({ bucket: z.string(), path: z.string(), altText: z.string().nullable() })
    .nullable(),
  mobileImage: z
    .object({ bucket: z.string(), path: z.string(), altText: z.string().nullable() })
    .nullable()
    .default(null),
  // SDK 0.60: the admin-picked product for the split layout (null = the storefront picks one). Only a
  // publicly visible product is returned.
  featuredProduct: PublicProductSchema.nullable().default(null),
  /** Which of its photos to show (null = its main photo). */
  featuredMediaId: z.string().nullable().default(null),
  /** Text for the product's name tag (null = the product name). */
  featuredLabel: z.string().nullable().default(null),
  featuredShowPrice: z.boolean().default(true),
});
export type PublicStorefrontHero = z.infer<typeof PublicStorefrontHeroSchema>;

export const PublicStorefrontContentSchema = z.object({
  hero: PublicStorefrontHeroSchema.nullable(),
  featuredHeading: z.string().nullable(),
  featuredProducts: z.array(PublicProductSchema),
  featuredCollections: z.array(PublicCollectionSummarySchema),
});
export type PublicStorefrontContent = z.infer<typeof PublicStorefrontContentSchema>;
