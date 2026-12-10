import { describe, expect, it } from "vitest";

import {
  TRANSLATION_FIELDS_BY_TYPE,
  TranslationEntityTypeSchema,
  type PublicStorefrontTranslations,
} from "../../../src/contracts/storefront/translations";
import {
  TRANSLATION_FIELDS,
  arabicText,
  buildTranslationFields,
  isTranslationFormDirty,
  translateNamed,
  translateProduct,
  translationFormIssue,
  translationToForm,
} from "./translations";

const map: PublicStorefrontTranslations = {
  locale: "ar",
  products: { p1: { name: "تيشيرت يومي" } },
  categories: { c1: { name: "تيشيرتات" } },
  collections: { k1: { name: "أساسيات", description: "قطع كل يوم" } },
  vendors: {},
  promotions: { o1: { name: "اشترِ 2 واحصل على 1" } },
  home: null,
};

describe("translation editor fields", () => {
  it("match the API contract keys for every entity type", () => {
    for (const type of TranslationEntityTypeSchema.options) {
      const contract = Object.keys(TRANSLATION_FIELDS_BY_TYPE[type].shape).sort();
      expect(TRANSLATION_FIELDS[type].map((d) => d.key).sort()).toEqual(contract);
    }
  });

  it("builds trimmed fields, blanks as null, and checks limits", () => {
    const form = translationToForm("product", { name: "تيشيرت" });
    expect(form).toEqual({ name: "تيشيرت", description: "" });
    form.description = "  وصف  ";
    expect(buildTranslationFields("product", form)).toEqual({
      name: "تيشيرت",
      description: "وصف",
    });
    expect(isTranslationFormDirty("product", form, translationToForm("product", null))).toBe(true);
    expect(translationFormIssue("vendor", { name: "x".repeat(201) })).toEqual({
      key: "name",
      max: 200,
    });
  });
});

describe("storefront overlay", () => {
  it("uses the Arabic value where there is one, else the original", () => {
    expect(arabicText("Tee", { name: " تيشيرت " }, "name")).toBe("تيشيرت");
    expect(arabicText("Tee", { name: "  " }, "name")).toBe("Tee");
    expect(arabicText(null, undefined, "description")).toBeNull();
  });

  it("translates a product with its categories and offers", () => {
    const product = {
      id: "p1",
      name: "Everyday Tee",
      description: "Soft cotton",
      categories: [{ id: "c1", slug: "tees", name: "Tees" }],
      offers: [{ id: "o1", name: "B2G1", buyQuantity: 2, getQuantity: 1 }],
      vendor: { id: "v1", slug: "zee", name: "Zee" },
    } as never;
    const out = translateProduct(product, map) as unknown as Record<string, unknown>;
    expect(out.name).toBe("تيشيرت يومي");
    expect(out.description).toBe("Soft cotton");
    expect(out.categories).toEqual([{ id: "c1", slug: "tees", name: "تيشيرتات" }]);
    expect((out.offers as { name: string }[])[0]!.name).toBe("اشترِ 2 واحصل على 1");
    expect((out.vendor as { name: string }).name).toBe("Zee");
    expect(translateProduct(product, null)).toBe(product);
  });

  it("translates named items without adding missing keys", () => {
    expect(
      translateNamed({ id: "k1", name: "Basics", description: null }, map.collections.k1),
    ).toEqual({ id: "k1", name: "أساسيات", description: "قطع كل يوم" });
    expect(translateNamed({ id: "v1", name: "Zee" }, { name: "زي" })).toEqual({
      id: "v1",
      name: "زي",
    });
  });
});
