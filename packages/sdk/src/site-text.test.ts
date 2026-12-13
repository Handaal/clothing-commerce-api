import { describe, expect, it } from "vitest";

import { SiteTextSchema } from "../../../src/contracts/storefront/site-text";
import {
  buildSiteTextRequest,
  defaultSiteTextList,
  isSiteTextFormDirty,
  parseSiteTextBody,
  resolveSiteText,
  SITE_TEXT_DEFAULTS,
  SITE_TEXT_FIELDS,
  SITE_TEXT_GROUPS,
  SITE_TEXT_TEXT_KEYS,
  siteTextIssueMessage,
  siteTextPlaceholder,
  siteTextToForm,
  validateSiteTextForm,
  buildSiteTextDocument,
  isSiteTextSharedKey,
  isArabicWebsiteOn,
  hiddenSiteTextBoxes,
  SITE_TEXT_BOXES,
  SITE_TEXT_BOX_GROUP_ID,
} from "./site-text";
import { SiteTextArabicSchema } from "../../../src/contracts/storefront/site-text";
import { SITE_TEXT_DEFAULTS_AR } from "./site-text-ar";

describe("site text catalog", () => {
  it("covers every contract key exactly once across the editor groups", () => {
    // `ar` is the Arabic section (edited on the editor's Arabic tab), not a field of its own.
    const contractKeys = Object.keys(SiteTextSchema.shape)
      .filter((key) => !["ar", "arabicWebsite", "hiddenBoxes"].includes(key))
      .sort();
    const grouped = SITE_TEXT_GROUPS.flatMap((g) => g.fields);
    expect([...grouped].sort()).toEqual(contractKeys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(Object.keys(SITE_TEXT_FIELDS).sort()).toEqual(contractKeys);
  });

  it("every field and group has English and Arabic labels", () => {
    for (const def of Object.values(SITE_TEXT_FIELDS)) {
      expect(def.label.en.length).toBeGreaterThan(0);
      expect(def.label.ar.length).toBeGreaterThan(0);
    }
    for (const group of SITE_TEXT_GROUPS) expect(group.label.ar.length).toBeGreaterThan(0);
  });

  it("the built-in defaults satisfy the API contract", () => {
    const doc = buildSiteTextRequest({
      ...siteTextToForm(null),
      texts: {
        ...SITE_TEXT_DEFAULTS,
        contactEmail: "help@example.com",
        contactWhatsapp: "201001234567",
      },
      announcements: defaultSiteTextList("announcements") as string[],
      faqItems: defaultSiteTextList("faqItems") as never,
      termsSections: defaultSiteTextList("termsSections") as never,
      shippingSections: defaultSiteTextList("shippingSections") as never,
    });
    expect(SiteTextSchema.safeParse(doc).success).toBe(true);
  });
});

describe("resolveSiteText", () => {
  it("falls back to built-in text and fills the store name", () => {
    const resolved = resolveSiteText({});
    expect(resolved.texts.newArrivalsTitle).toBe("New arrivals");
    expect(resolved.texts.seoTitle).toBe("Zee Store — Everyday fits, fresh drops");
    expect(resolved.announcements).toBeNull();
    expect(resolved.faqItems.length).toBeGreaterThan(0);
  });

  it("uses admin values, including a renamed store and an emptied list", () => {
    const resolved = resolveSiteText({
      storeName: "Nile Wear",
      newArrivalsTitle: "Fresh in",
      announcements: [],
      faqItems: [{ question: "Q?", answer: "Shop at {storeName}." }],
    });
    expect(resolved.texts.newArrivalsTitle).toBe("Fresh in");
    expect(resolved.texts.seoTitle).toBe("Nile Wear — Everyday fits, fresh drops");
    expect(resolved.announcements).toEqual([]);
    expect(resolved.faqItems).toEqual([{ question: "Q?", answer: "Shop at Nile Wear." }]);
  });
});

describe("parseSiteTextBody", () => {
  it("splits paragraphs and bullets and keeps only safe links", () => {
    const blocks = parseSiteTextBody(
      "Hello [track](/track) and [bad](javascript:alert(1)).\n\n- one\n- [two](https://x.example)",
    );
    expect(blocks).toEqual([
      {
        type: "paragraph",
        inlines: [
          { type: "text", text: "Hello " },
          { type: "link", text: "track", href: "/track" },
          { type: "text", text: " and " },
          { type: "text", text: "bad" },
          { type: "text", text: ")." },
        ],
      },
      {
        type: "list",
        items: [
          [{ type: "text", text: "one" }],
          [{ type: "link", text: "two", href: "https://x.example" }],
        ],
      },
    ]);
  });
});

describe("editor form", () => {
  it("round-trips a document and treats blanks as built-in", () => {
    const form = siteTextToForm({ footerTagline: "Hi", faqItems: [] });
    expect(form.texts.footerTagline).toBe("Hi");
    expect(form.texts.faqTitle).toBe("");
    expect(form.faqItems).toEqual([]);
    expect(form.termsSections).toBeNull();
    const doc = buildSiteTextRequest({ ...form, texts: { ...form.texts, faqTitle: "  " } });
    expect(doc.faqTitle).toBeNull();
    expect(doc.footerTagline).toBe("Hi");
    expect(doc.faqItems).toEqual([]);
    expect(doc.termsSections).toBeNull();
    expect(SITE_TEXT_TEXT_KEYS.every((k) => k in doc)).toBe(true);
  });

  it("validates lengths, links, email, phone and list items", () => {
    const form = siteTextToForm(null);
    form.texts.newArrivalsLink = "x".repeat(41);
    form.texts.brandNoteCtaHref = "javascript:alert(1)";
    form.texts.contactEmail = "nope";
    form.texts.contactWhatsapp = "+20 100";
    form.faqItems = [{ question: "Q", answer: " " }];
    const issues = validateSiteTextForm(form);
    expect(issues.newArrivalsLink).toEqual({ code: "too_long", max: 40 });
    expect(issues.brandNoteCtaHref?.code).toBe("unsafe_link");
    expect(issues.contactEmail?.code).toBe("email_format");
    expect(issues.contactWhatsapp?.code).toBe("phone_format");
    expect(issues.faqItems).toEqual({ code: "item_required", index: 0 });
    expect(siteTextIssueMessage(issues.faqItems!, "en")).toContain("Item 1");
    expect(siteTextIssueMessage(issues.newArrivalsLink!, "ar")).toContain("40");
    expect(validateSiteTextForm(siteTextToForm(null))).toEqual({});
  });

  it("shows built-in text as the placeholder and detects changes", () => {
    const form = siteTextToForm(null);
    expect(siteTextPlaceholder("faqIntro", form)).toContain("Zee Store");
    const renamed = { ...form, texts: { ...form.texts, storeName: "Nile Wear" } };
    expect(siteTextPlaceholder("faqIntro", renamed)).toContain("Nile Wear");
    expect(isSiteTextFormDirty(form, renamed)).toBe(true);
    expect(isSiteTextFormDirty(form, siteTextToForm({}))).toBe(false);
  });
});

describe("Arabic site text (SDK 0.73)", () => {
  it("Arabic website: owner Arabic, else owner English, else built-in Arabic", () => {
    const resolved = resolveSiteText(
      { faqTitle: "Help", termsTitle: "Rules", ar: { faqTitle: "مساعدة" } },
      "ar",
    );
    expect(resolved.texts.faqTitle).toBe("مساعدة");
    expect(resolved.texts.termsTitle).toBe("Rules");
    expect(resolved.texts.shippingTitle).toBe(SITE_TEXT_DEFAULTS_AR.shippingTitle);
    // The English website ignores the Arabic section.
    expect(resolveSiteText({ ar: { faqTitle: "مساعدة" } }).texts.faqTitle).toBe(
      SITE_TEXT_DEFAULTS.faqTitle,
    );
  });

  it("lists: Arabic list, else the owner's list, else the built-in Arabic list", () => {
    const own = [{ question: "Q?", answer: "A." }];
    expect(resolveSiteText({ faqItems: own }, "ar").faqItems).toEqual(own);
    expect(
      resolveSiteText({ faqItems: own, ar: { faqItems: [{ question: "س؟", answer: "ج." }] } }, "ar")
        .faqItems[0]!.question,
    ).toBe("س؟");
    expect(resolveSiteText({}, "ar").faqItems[0]!.question).toMatch(/[\u0600-\u06FF]/u);
  });

  it("round-trips the Arabic form and leaves the shared keys out", () => {
    const doc = { contactEmail: "a@b.co", ar: { faqTitle: "مساعدة" } };
    const ar = siteTextToForm(doc, "ar");
    expect(ar.texts.faqTitle).toBe("مساعدة");
    ar.texts.contactEmail = "ignored@x.co";
    const built = buildSiteTextDocument(siteTextToForm(doc), ar);
    expect(built.contactEmail).toBe("a@b.co");
    expect(built.ar).toMatchObject({ faqTitle: "مساعدة" });
    expect(built.ar).not.toHaveProperty("contactEmail");
    expect(SiteTextArabicSchema.safeParse(built.ar).success).toBe(true);
    expect(buildSiteTextDocument(siteTextToForm({}), siteTextToForm({}, "ar")).ar).toBeNull();
    expect(isSiteTextSharedKey("contactWhatsapp")).toBe(true);
  });

  it("Arabic placeholders show the owner's English text, else the built-in Arabic", () => {
    const en = siteTextToForm({ faqTitle: "Help" });
    const ar = siteTextToForm({}, "ar");
    expect(siteTextPlaceholder("faqTitle", ar, en)).toBe("Help");
    expect(siteTextPlaceholder("termsTitle", ar, en)).toBe(SITE_TEXT_DEFAULTS_AR.termsTitle);
    expect((defaultSiteTextList("faqItems", "ar") as { question: string }[])[0]!.question).toMatch(
      /[\u0600-\u06FF]/u,
    );
  });
});

describe("Arabic website switch (SDK 0.75)", () => {
  it("is off unless the owner turned it on", () => {
    expect(isArabicWebsiteOn(undefined)).toBe(false);
    expect(isArabicWebsiteOn({})).toBe(false);
    expect(isArabicWebsiteOn({ arabicWebsite: false })).toBe(false);
    expect(isArabicWebsiteOn({ arabicWebsite: true })).toBe(true);
  });

  it("is saved only when the editor passes it", () => {
    const en = siteTextToForm({});
    const ar = siteTextToForm({}, "ar");
    expect(buildSiteTextDocument(en, ar)).not.toHaveProperty("arabicWebsite");
    expect(buildSiteTextDocument(en, ar, true).arabicWebsite).toBe(true);
    expect(buildSiteTextDocument(en, ar, false).arabicWebsite).toBe(false);
    expect(SiteTextSchema.safeParse(buildSiteTextDocument(en, ar, true)).success).toBe(true);
  });
});

describe("home page promise boxes (SDK 0.77)", () => {
  it("the editor group holds every box's texts, with Arabic built-ins using the same live amounts", () => {
    const group = SITE_TEXT_GROUPS.find((g) => g.id === SITE_TEXT_BOX_GROUP_ID)!;
    expect(group.fields).toEqual(SITE_TEXT_BOXES.flatMap((box) => box.fields));
    const tokens = (text: string) => text.match(/\{\w+\}/gu) ?? [];
    for (const box of SITE_TEXT_BOXES)
      for (const key of box.fields)
        expect(tokens(SITE_TEXT_DEFAULTS_AR[key]!)).toEqual(tokens(SITE_TEXT_DEFAULTS[key]));
  });

  it("saves the hidden boxes only when passed, in website order", () => {
    const en = siteTextToForm({});
    const ar = siteTextToForm({}, "ar");
    expect(buildSiteTextDocument(en, ar)).not.toHaveProperty("hiddenBoxes");
    const doc = buildSiteTextDocument(en, ar, false, ["help", "cod"]);
    expect(doc.hiddenBoxes).toEqual(["cod", "help"]);
    expect(SiteTextSchema.safeParse(doc).success).toBe(true);
    expect(hiddenSiteTextBoxes(doc)).toEqual(["cod", "help"]);
    expect(hiddenSiteTextBoxes({})).toEqual([]);
  });
});
