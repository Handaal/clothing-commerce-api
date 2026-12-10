import { z } from "zod";

/**
 * Storefront ARABIC TEXT for shop data (SDK 0.73).
 *
 * Product, category, collection, brand (vendor) and offer names are written once, in whatever language
 * the owner types. This lets the owner add an Arabic version of each one, plus the home hero, from Admin
 * Mobile and the POS. The Arabic website shows the Arabic version where there is one and the original
 * text everywhere else; the English website never reads these.
 *
 * Stored one row per (tenant, entity type, entity, locale). Only "ar" exists today; the locale stays in
 * the key so another language needs no new table. Site text (promo bar, pages, footer…) keeps its own
 * document and carries its Arabic version in `siteText.ar` (src/contracts/storefront/site-text.ts).
 */

export const TranslationLocaleSchema = z.enum(["ar"]);
export type TranslationLocale = z.infer<typeof TranslationLocaleSchema>;

export const TranslationEntityTypeSchema = z.enum([
  "product",
  "category",
  "collection",
  "vendor",
  "promotion",
  "home",
]);
export type TranslationEntityType = z.infer<typeof TranslationEntityTypeSchema>;

const text = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

/** Name + description: products, categories, collections. */
export const NamedTranslationFieldsSchema = z
  .object({ name: text(200), description: text(5000) })
  .strict();
/** Name only: brands (vendors) and offers. */
export const NameOnlyTranslationFieldsSchema = z.object({ name: text(200) }).strict();
/** The home page's hero and featured-picks heading (same limits as the English fields). */
export const HomeTranslationFieldsSchema = z
  .object({
    heroEyebrow: text(80),
    heroTitle: text(160),
    heroSubtitle: text(400),
    heroCtaLabel: text(40),
    heroFeaturedLabel: text(80),
    featuredHeading: text(120),
  })
  .strict();

export type NamedTranslationFields = z.infer<typeof NamedTranslationFieldsSchema>;
export type NameOnlyTranslationFields = z.infer<typeof NameOnlyTranslationFieldsSchema>;
export type HomeTranslationFields = z.infer<typeof HomeTranslationFieldsSchema>;
/** Any entity's fields (the union of every key; each entity type accepts only its own keys). */
export type TranslationFields = NamedTranslationFields &
  NameOnlyTranslationFields &
  HomeTranslationFields;

export const TRANSLATION_FIELDS_BY_TYPE = {
  product: NamedTranslationFieldsSchema,
  category: NamedTranslationFieldsSchema,
  collection: NamedTranslationFieldsSchema,
  vendor: NameOnlyTranslationFieldsSchema,
  promotion: NameOnlyTranslationFieldsSchema,
  home: HomeTranslationFieldsSchema,
} as const satisfies Record<TranslationEntityType, z.ZodType>;

const FieldsRecordSchema = z.record(z.string(), z.string());

/** One entity's saved translation (management read). */
export const StorefrontTranslationSchema = z.object({
  entityType: TranslationEntityTypeSchema,
  /** The product/category/… id; for "home" the tenant id. */
  entityId: z.uuid(),
  locale: TranslationLocaleSchema,
  fields: FieldsRecordSchema,
  updatedAt: z.string(),
});
export type StorefrontTranslation = z.infer<typeof StorefrontTranslationSchema>;

/** Management list: every saved translation of one entity type. */
export const StorefrontTranslationListResponseSchema = z.object({
  translations: z.array(StorefrontTranslationSchema),
});
export type StorefrontTranslationListResponse = z.infer<
  typeof StorefrontTranslationListResponseSchema
>;

/**
 * PUT body: the entity's whole Arabic text (blank/null keys are dropped; all blank = remove it).
 * Fields are checked against the entity type in the service (TRANSLATION_FIELDS_BY_TYPE).
 */
export const UpdateStorefrontTranslationRequestSchema = z
  .object({
    locale: TranslationLocaleSchema.default("ar"),
    fields: z.record(z.string(), z.string().nullable()),
  })
  .strict();
export type UpdateStorefrontTranslationRequest = z.infer<
  typeof UpdateStorefrontTranslationRequestSchema
>;

/** PUT response: the saved translation, or null when every field was blank (removed). */
export const UpdateStorefrontTranslationResponseSchema = z.object({
  translation: StorefrontTranslationSchema.nullable(),
});
export type UpdateStorefrontTranslationResponse = z.infer<
  typeof UpdateStorefrontTranslationResponseSchema
>;

const IdMapSchema = z.record(z.string(), FieldsRecordSchema);

/** PUBLIC read: every Arabic text of an active tenant, keyed by entity id. */
export const PublicStorefrontTranslationsSchema = z.object({
  locale: TranslationLocaleSchema,
  products: IdMapSchema,
  categories: IdMapSchema,
  collections: IdMapSchema,
  vendors: IdMapSchema,
  promotions: IdMapSchema,
  home: FieldsRecordSchema.nullable(),
});
export type PublicStorefrontTranslations = z.infer<typeof PublicStorefrontTranslationsSchema>;
