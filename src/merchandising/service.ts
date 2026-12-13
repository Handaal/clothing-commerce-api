import { z } from "zod";

import { type AuthorizationContext, type AuthorizationService } from "../authorization";
import {
  CATALOG_MEDIA_BUCKET,
  nullMediaUploadSigner,
  type MediaUploadSigner,
} from "../catalog/catalog-management-service";
import { shapePublicProduct } from "../catalog/public-product-shape";
import { shapeCollectionSummary } from "../catalog/storefront-collection-service";
import {
  CreateSaleRequestSchema,
  SaleStatusSchema,
  UpdateSaleRequestSchema,
  type CreateSaleRequest,
  type UpdateSaleRequest,
} from "../contracts/management/sales";
import {
  CreateStorefrontHeroImageIntentRequestSchema,
  UpdateStorefrontContentRequestSchema,
  type CreateStorefrontHeroImageIntentRequest,
  type StorefrontHeroImageIntent,
  type UpdateStorefrontContentRequest,
} from "../contracts/management/storefront-content";
import {
  PublicStorefrontHeroSchema,
  type PublicStorefrontContent,
} from "../contracts/storefront/content";
import {
  PublicStorefrontSiteTextSchema,
  UpdateStorefrontSiteTextRequestSchema,
  type PublicStorefrontSiteText,
  type StorefrontSiteText,
} from "../contracts/storefront/site-text";
import {
  PublicStorefrontTranslationsSchema,
  TRANSLATION_FIELDS_BY_TYPE,
  TranslationEntityTypeSchema,
  TranslationLocaleSchema,
  UpdateStorefrontTranslationRequestSchema,
  type PublicStorefrontTranslations,
  type StorefrontTranslationListResponse,
  type TranslationLocale,
  type UpdateStorefrontTranslationResponse,
} from "../contracts/storefront/translations";
import {
  CreateCatalogImageIntentRequestSchema,
  type CatalogImageIntent,
} from "../contracts/management/catalog-images";
import { MerchandisingError } from "./errors";
import type { MerchandisingRepository } from "./repository";

/**
 * Storefront merchandising application service.
 *
 * - Sales are pricing, so they reuse the promotions vocabulary: promotions.read to view and
 *   promotions.manage to create/edit/activate/delete.
 * - Storefront content is curated catalog merchandising, so — like collections — it is authorized by
 *   catalog.author tenant-wide (read and write).
 *
 * Business rules (scope validation, tenant ownership of every referenced id, safe links, image path
 * scoping, best-price selection) are enforced by the database functions; this layer authorizes,
 * validates transport shape, and translates.
 */
export const MerchandisingPermission = {
  salesRead: "promotions.read",
  salesManage: "promotions.manage",
  content: "catalog.author",
} as const;

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

function parse<T>(
  schema: z.ZodType<T>,
  input: unknown,
  code: "INVALID_SALE" | "INVALID_STOREFRONT_CONTENT",
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new MerchandisingError(code, result.error.issues[0]?.message);
  }
  return result.data;
}

/** Keep only set values (null/undefined both mean "use the fallback text"). */
function dropNulls(record: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== null && value !== undefined),
  );
}

/** The DB hero carries the featured product as a raw row projection; shape it like catalog products. */
function shapePublicHero(raw: unknown) {
  const { featuredProduct, ...rest } = (raw ?? {}) as Record<string, unknown>;
  return PublicStorefrontHeroSchema.parse({
    ...rest,
    featuredProduct:
      featuredProduct === null || featuredProduct === undefined
        ? null
        : shapePublicProduct(featuredProduct),
  });
}

const DbPublicContentSchema = z.object({
  hero: z.unknown().nullable(),
  featuredHeading: z.string().nullable(),
  featuredProducts: z.array(z.unknown()),
  featuredCollections: z.array(z.unknown()),
});

export class MerchandisingService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: MerchandisingRepository,
    private readonly mediaSigner: MediaUploadSigner = nullMediaUploadSigner,
    private readonly generateId: () => string = () => crypto.randomUUID(),
  ) {}

  private authorize(context: AuthorizationContext, permissionKey: string) {
    return this.authorization.authorize(context, { permissionKey });
  }

  // ---- Sales ----
  async listSales(context: AuthorizationContext) {
    const proof = await this.authorize(context, MerchandisingPermission.salesRead);
    return this.repository.listSales(proof);
  }
  async getSale(context: AuthorizationContext, id: string) {
    const proof = await this.authorize(context, MerchandisingPermission.salesRead);
    return this.repository.getSale(proof, parse(z.uuid(), id, "INVALID_SALE"));
  }
  async createSale(context: AuthorizationContext, key: string, input: CreateSaleRequest) {
    const proof = await this.authorize(context, MerchandisingPermission.salesManage);
    return this.repository.createSale(
      proof,
      key,
      parse(CreateSaleRequestSchema, input, "INVALID_SALE"),
    );
  }
  async updateSale(context: AuthorizationContext, id: string, input: UpdateSaleRequest) {
    const proof = await this.authorize(context, MerchandisingPermission.salesManage);
    return this.repository.updateSale(
      proof,
      parse(z.uuid(), id, "INVALID_SALE"),
      parse(UpdateSaleRequestSchema, input, "INVALID_SALE"),
    );
  }
  async setSaleStatus(context: AuthorizationContext, id: string, status: unknown) {
    const proof = await this.authorize(context, MerchandisingPermission.salesManage);
    return this.repository.setSaleStatus(
      proof,
      parse(z.uuid(), id, "INVALID_SALE"),
      parse(SaleStatusSchema, status, "INVALID_SALE"),
    );
  }
  async deleteSale(context: AuthorizationContext, id: string) {
    const proof = await this.authorize(context, MerchandisingPermission.salesManage);
    return this.repository.deleteSale(proof, parse(z.uuid(), id, "INVALID_SALE"));
  }

  // ---- Storefront content ----
  async getStorefrontContent(context: AuthorizationContext) {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    return this.repository.getStorefrontContent(proof);
  }

  async updateStorefrontContent(
    context: AuthorizationContext,
    input: UpdateStorefrontContentRequest,
  ) {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    const body = parse(UpdateStorefrontContentRequestSchema, input, "INVALID_STOREFRONT_CONTENT");
    // Images must be ones this tenant obtained from the hero-image intent (DB re-checks the prefix).
    const outsideTenant = (image: { bucket: string; path: string } | null | undefined) =>
      !!image &&
      (image.bucket !== CATALOG_MEDIA_BUCKET ||
        !image.path.startsWith(`${context.tenant.id}/storefront/`) ||
        image.path.includes(".."));
    if (outsideTenant(body.hero.image) || outsideTenant(body.hero.mobileImage)) {
      throw new MerchandisingError(
        "INVALID_STOREFRONT_CONTENT",
        "The hero image must be uploaded through the storefront hero-image intent.",
      );
    }
    return this.repository.updateStorefrontContent(proof, body);
  }

  async createHeroImageIntent(
    context: AuthorizationContext,
    input: CreateStorefrontHeroImageIntentRequest,
  ): Promise<StorefrontHeroImageIntent> {
    await this.authorize(context, MerchandisingPermission.content);
    const body = parse(
      CreateStorefrontHeroImageIntentRequestSchema,
      input,
      "INVALID_STOREFRONT_CONTENT",
    );
    // Server-chosen, tenant-scoped destination; the client cannot pick the path.
    const path = `${context.tenant.id}/storefront/${this.generateId()}.${EXTENSION[body.contentType] ?? "bin"}`;
    const signed = await this.mediaSigner.sign(CATALOG_MEDIA_BUCKET, path, body.contentType);
    return {
      bucket: CATALOG_MEDIA_BUCKET,
      path,
      contentType: body.contentType,
      uploadUrl: signed?.url ?? null,
      expiresAt: signed?.expiresAt ?? null,
    };
  }

  /** Site text (SDK 0.52): all website copy outside the catalog and hero. catalog.author, like content. */
  async getStorefrontSiteText(context: AuthorizationContext): Promise<StorefrontSiteText> {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    return this.repository.getStorefrontSiteText(proof);
  }

  async updateStorefrontSiteText(
    context: AuthorizationContext,
    input: unknown,
  ): Promise<StorefrontSiteText> {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    const body = parse(UpdateStorefrontSiteTextRequestSchema, input, "INVALID_STOREFRONT_CONTENT");
    // Store only meaningful values: null/absent both mean "built-in text", so drop nulls (in the
    // Arabic section too, and the section itself when nothing is left in it).
    const { ar, arabicWebsite, hiddenBoxes, ...english } = body.siteText;
    const document: Record<string, unknown> = dropNulls(english);
    // SDK 0.73: `ar` omitted (an app from before the Arabic editor) keeps the saved Arabic section;
    // `ar: null` removes it. SDK 0.75: the same for the Arabic-website switch, and SDK 0.77 for the
    // hidden promise boxes.
    const saved =
      ar === undefined || arabicWebsite === undefined || hiddenBoxes === undefined
        ? (await this.repository.getStorefrontSiteText(proof)).siteText
        : undefined;
    const arabic = dropNulls(ar ?? (ar === undefined ? saved?.ar : undefined) ?? {});
    if (Object.keys(arabic).length > 0) document.ar = arabic;
    // Only "on" is stored: absent means English only.
    if ((arabicWebsite === undefined ? saved?.arabicWebsite : arabicWebsite) === true)
      document.arabicWebsite = true;
    // Only hidden boxes are stored: absent means all of them show.
    const hidden = hiddenBoxes === undefined ? saved?.hiddenBoxes : hiddenBoxes;
    if (hidden && hidden.length > 0) document.hiddenBoxes = [...new Set(hidden)];
    return this.repository.updateStorefrontSiteText(proof, document);
  }

  /** SDK 0.73: every saved Arabic text of one entity type (catalog.author, like the site text). */
  async listStorefrontTranslations(
    context: AuthorizationContext,
    entityType: unknown,
  ): Promise<StorefrontTranslationListResponse> {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    const type = parse(TranslationEntityTypeSchema, entityType, "INVALID_STOREFRONT_CONTENT");
    return this.repository.listStorefrontTranslations(proof, type);
  }

  /**
   * SDK 0.73: replace one entity's Arabic text. Blank values are dropped; all blank removes it. "home"
   * is the tenant's own hero, so its id is always the tenant id (whatever the path says).
   */
  async updateStorefrontTranslation(
    context: AuthorizationContext,
    entityType: unknown,
    entityId: unknown,
    input: unknown,
  ): Promise<UpdateStorefrontTranslationResponse> {
    const proof = await this.authorize(context, MerchandisingPermission.content);
    const type = parse(TranslationEntityTypeSchema, entityType, "INVALID_STOREFRONT_CONTENT");
    const body = parse(
      UpdateStorefrontTranslationRequestSchema,
      input,
      "INVALID_STOREFRONT_CONTENT",
    );
    const trimmed = Object.fromEntries(
      Object.entries(body.fields).map(([key, value]) => [key, value?.trim() || null]),
    );
    const fields = dropNulls(
      parse(
        TRANSLATION_FIELDS_BY_TYPE[type] as z.ZodType<Record<string, string | null | undefined>>,
        trimmed,
        "INVALID_STOREFRONT_CONTENT",
      ),
    );
    const id =
      type === "home" ? context.tenant.id : parse(z.uuid(), entityId, "INVALID_STOREFRONT_CONTENT");
    return this.repository.upsertStorefrontTranslation(proof, {
      entityType: type,
      entityId: id,
      locale: body.locale,
      fields: fields as Record<string, string>,
    });
  }

  /** PUBLIC: no session; unknown or inactive tenants read empty maps (the original text everywhere). */
  async getPublicStorefrontTranslations(
    tenantId: string,
    locale: TranslationLocale = "ar",
  ): Promise<PublicStorefrontTranslations> {
    const lang = TranslationLocaleSchema.parse(locale);
    const empty: PublicStorefrontTranslations = {
      locale: lang,
      products: {},
      categories: {},
      collections: {},
      vendors: {},
      promotions: {},
      home: null,
    };
    const raw = await this.repository.getPublicStorefrontTranslations(tenantId, lang);
    const parsed = PublicStorefrontTranslationsSchema.safeParse(raw);
    return parsed.success ? parsed.data : empty;
  }

  /** PUBLIC: no session; unknown or inactive tenants read an empty document (built-in text). */
  async getPublicStorefrontSiteText(tenantId: string): Promise<PublicStorefrontSiteText> {
    const raw = await this.repository.getPublicStorefrontSiteText(tenantId);
    const parsed = PublicStorefrontSiteTextSchema.safeParse(raw);
    // A document written before a contract tightening must never break the website: fall back.
    return parsed.success ? parsed.data : { siteText: {} };
  }

  /** SDK 0.53: destination for a collection cover / category image ("<tenant>/catalog/<id>.<ext>"). */
  async createCatalogImageIntent(
    context: AuthorizationContext,
    input: unknown,
  ): Promise<CatalogImageIntent> {
    await this.authorize(context, MerchandisingPermission.content);
    const body = parse(CreateCatalogImageIntentRequestSchema, input, "INVALID_STOREFRONT_CONTENT");
    const path = `${context.tenant.id}/catalog/${this.generateId()}.${EXTENSION[body.contentType] ?? "bin"}`;
    const signed = await this.mediaSigner.sign(CATALOG_MEDIA_BUCKET, path, body.contentType);
    return {
      bucket: CATALOG_MEDIA_BUCKET,
      path,
      contentType: body.contentType,
      uploadUrl: signed?.url ?? null,
      expiresAt: signed?.expiresAt ?? null,
    };
  }

  /** PUBLIC: no session; the tenant is explicit and the DB projection is published-only. */
  async getPublicStorefrontContent(
    tenantId: string,
    brandId: string | null,
  ): Promise<PublicStorefrontContent> {
    const raw = DbPublicContentSchema.parse(
      await this.repository.getPublicStorefrontContent(tenantId, brandId),
    );
    return {
      hero: raw.hero === null ? null : shapePublicHero(raw.hero),
      featuredHeading: raw.featuredHeading,
      featuredProducts: raw.featuredProducts.map(shapePublicProduct),
      featuredCollections: raw.featuredCollections.map(shapeCollectionSummary),
    };
  }
}
