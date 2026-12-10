import type { PublicProduct } from "../../../src/contracts/storefront/catalog";
import type {
  PublicStorefrontTranslations,
  StorefrontTranslation,
  TranslationEntityType,
} from "../../../src/contracts/storefront/translations";

// Storefront ARABIC TEXT for shop data (SDK 0.73) — one shared definition for the three channels:
//   • Admin Mobile and the POS show an "Arabic (website)" box under each name/description they edit,
//     using `TRANSLATION_FIELDS` for keys, labels and limits and `buildTranslationFields` for the PUT;
//   • the Storefront overlays the public map on the Arabic website with `arabicText` / `translateProduct`.
// A blank Arabic box means "show the original text on the Arabic website".

type Bilingual = Readonly<{ en: string; ar: string }>;
const L = (en: string, ar: string): Bilingual => ({ en, ar });

export interface TranslationFieldDef {
  key: string;
  label: Bilingual;
  max: number;
  multiline: boolean;
}

const NAME: TranslationFieldDef = {
  key: "name",
  label: L("Arabic name (website)", "الاسم بالعربية (الموقع)"),
  max: 200,
  multiline: false,
};
const DESCRIPTION: TranslationFieldDef = {
  key: "description",
  label: L("Arabic description (website)", "الوصف بالعربية (الموقع)"),
  max: 5000,
  multiline: true,
};

/** The Arabic fields each entity type has, in editor order (limits match the API contract). */
export const TRANSLATION_FIELDS: Readonly<
  Record<TranslationEntityType, readonly TranslationFieldDef[]>
> = {
  product: [NAME, DESCRIPTION],
  category: [NAME, DESCRIPTION],
  collection: [NAME, DESCRIPTION],
  vendor: [NAME],
  promotion: [NAME],
  home: [
    {
      key: "heroEyebrow",
      label: L("Arabic small heading", "العنوان الصغير بالعربية"),
      max: 80,
      multiline: false,
    },
    {
      key: "heroTitle",
      label: L("Arabic headline", "العنوان الرئيسي بالعربية"),
      max: 160,
      multiline: false,
    },
    {
      key: "heroSubtitle",
      label: L("Arabic supporting text", "النص المساعد بالعربية"),
      max: 400,
      multiline: true,
    },
    {
      key: "heroCtaLabel",
      label: L("Arabic button text", "نص الزر بالعربية"),
      max: 40,
      multiline: false,
    },
    {
      key: "heroFeaturedLabel",
      label: L("Arabic product tag", "وسم المنتج بالعربية"),
      max: 80,
      multiline: false,
    },
    {
      key: "featuredHeading",
      label: L("Arabic featured heading", "عنوان المختارات بالعربية"),
      max: 120,
      multiline: false,
    },
  ],
};

/** A hint editors show once above the Arabic boxes. */
export const TRANSLATION_HINT: Bilingual = L(
  "Shown on the Arabic website. Leave blank to show the text above.",
  "يظهر في الموقع العربي. اتركه فارغًا لعرض النص أعلاه.",
);

/** Editor state for one entity: every field of its type as a string ("" = none). */
export function translationToForm(
  entityType: TranslationEntityType,
  fields: Readonly<Record<string, string>> | null | undefined,
): Record<string, string> {
  const form: Record<string, string> = {};
  for (const def of TRANSLATION_FIELDS[entityType]) form[def.key] = fields?.[def.key] ?? "";
  return form;
}

/** PUT `fields`: trimmed values, blank → null (dropped by the API). */
export function buildTranslationFields(
  entityType: TranslationEntityType,
  form: Readonly<Record<string, string>>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const def of TRANSLATION_FIELDS[entityType]) {
    const value = (form[def.key] ?? "").trim();
    out[def.key] = value === "" ? null : value;
  }
  return out;
}

/** The first field over its limit, or null. */
export function translationFormIssue(
  entityType: TranslationEntityType,
  form: Readonly<Record<string, string>>,
): { key: string; max: number } | null {
  for (const def of TRANSLATION_FIELDS[entityType]) {
    if ((form[def.key] ?? "").trim().length > def.max) return { key: def.key, max: def.max };
  }
  return null;
}

export function isTranslationFormDirty(
  entityType: TranslationEntityType,
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  return (
    JSON.stringify(buildTranslationFields(entityType, a)) !==
    JSON.stringify(buildTranslationFields(entityType, b))
  );
}

/** A management list as an id → fields map. */
export function translationsById(
  translations: readonly StorefrontTranslation[],
): Record<string, Record<string, string>> {
  return Object.fromEntries(translations.map((t) => [t.entityId, t.fields]));
}

// ---- Storefront overlay ----

/** The Arabic value when there is one, else the original. */
export function arabicText<T extends string | null>(
  original: T,
  fields: Readonly<Record<string, string>> | null | undefined,
  key: string,
): T | string {
  const value = fields?.[key]?.trim();
  return value ? value : original;
}

/** A public product with its Arabic name, description, categories, brand and offer names. */
export function translateProduct(
  product: PublicProduct,
  map: PublicStorefrontTranslations | null | undefined,
): PublicProduct {
  if (!map) return product;
  const own = map.products[product.id];
  return {
    ...product,
    name: arabicText(product.name, own, "name"),
    description: arabicText(product.description, own, "description"),
    ...(product.categories
      ? {
          categories: product.categories.map((c) => ({
            ...c,
            name: arabicText(c.name, map.categories[c.id], "name"),
          })),
        }
      : {}),
    ...(product.vendor
      ? {
          vendor: {
            ...product.vendor,
            name: arabicText(product.vendor.name, map.vendors[product.vendor.id], "name"),
          },
        }
      : {}),
    ...(product.offers
      ? {
          offers: product.offers.map((o) => ({
            ...o,
            name: arabicText(o.name, map.promotions[o.id], "name"),
          })),
        }
      : {}),
  };
}

/** Anything with an id + name (+ description): categories, collections, vendors. */
export function translateNamed<T extends { id: string; name: string; description?: string | null }>(
  item: T,
  fields: Readonly<Record<string, string>> | null | undefined,
): T {
  if (!fields) return item;
  return {
    ...item,
    name: arabicText(item.name, fields, "name"),
    ...("description" in item && item.description !== undefined
      ? { description: arabicText(item.description ?? null, fields, "description") }
      : {}),
  };
}
