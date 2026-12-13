import type { SiteTextFaqItem, SiteTextSection } from "../../../src/contracts/storefront/site-text";

/**
 * SDK 0.73: the website's built-in text in Arabic (moved here from the Storefront so the Admin Mobile and
 * POS editors can show it as the Arabic placeholder). The Arabic website uses, per field: the owner's
 * Arabic text, else the owner's English text, else this. `{storeName}` and `{returnWindow}` are filled in
 * like the English defaults. Keys not listed here (store name, contact email/WhatsApp, brand-note link)
 * fall back to the English defaults.
 */
export const SITE_TEXT_DEFAULTS_AR: Readonly<Record<string, string>> = {
  seoTitle: "{storeName} — ملابس يومية وتشكيلات جديدة",
  seoDescription: "ملابس يومية بأسلوب مميز — تشكيلات جديدة والدفع عند الاستلام في جميع أنحاء مصر.",
  newArrivalsEyebrow: "وصل حديثًا",
  newArrivalsTitle: "الجديد",
  newArrivalsLink: "عرض كل الجديد",
  bestSellersEyebrow: "الأكثر طلبًا",
  bestSellersTitle: "الأكثر مبيعًا",
  bestSellersLink: "تسوق الأكثر مبيعًا",
  featuredEyebrow: "مختارات لك",
  featuredLink: "تسوق الكل",
  collectionsEyebrow: "تشكيلات مختارة",
  collectionsTitle: "تسوق التشكيلات",
  collectionsLink: "كل التشكيلات",
  trustCodTitle: "الدفع عند الاستلام",
  trustCodBody: "ادفع للمندوب عند وصول طلبك.",
  trustDeliveryTitle: "توصيل مجاني فوق {freeDeliveryOver}",
  trustDeliveryBody: "وإلا فمن {deliveryFrom}، حسب المحافظة.",
  trustReturnsTitle: "استرجاع خلال {returnDays} يومًا",
  trustReturnsBody: "ليست مناسبة؟ [تعرّف على طريقة الاسترجاع](/shipping-returns).",
  trustWhatsappTitle: "مساعدة على واتساب",
  trustWhatsappBody: "راسلنا بخصوص المقاسات أو الطلبات",
  trustHelpTitle: "أشخاص حقيقيون وردود سريعة",
  trustHelpBody: "[تواصل معنا](/contact) بخصوص المقاسات أو الطلبات.",
  brandNoteEyebrow: "{storeName}",
  brandNoteTitle: "ملابس رجالية يومية، دون عناء الاختيار.",
  brandNoteBody:
    "تيشيرتات وقمصان وجينز وطبقات تناسب ما لديك بالفعل. راجع دليل المقاسات، واطلب في دقيقة، وادفع عند وصول طلبك.",
  brandNoteCtaLabel: "تسوق كل شيء",
  newsletterEyebrow: "تنبيهات الجديد",
  newsletterTitle: "كن أول من يعرف بالجديد.",
  newsletterBody:
    "القطع الجديدة وما عاد إلى المخزون، مباشرة إلى بريدك. بلا رسائل مزعجة، ويمكنك إلغاء الاشتراك في أي وقت.",
  emptyStoreEyebrow: "قريبًا",
  emptyStoreTitle: "أول تشكيلة في الطريق.",
  emptyStoreBody: "اشترك بالأسفل وسنراسلك فور وصولها.",
  footerTagline: "ملابس يومية بأسلوب مميز. تشكيلات جديدة، والدفع عند الاستلام في جميع أنحاء مصر.",
  contactHours: "الأحد–الخميس، 10:00–18:00 بتوقيت القاهرة",
  contactEyebrow: "تواصل معنا",
  contactTitle: "يسعدنا أن نسمع منك.",
  contactIntro:
    "لديك سؤال عن طلب أو قطعة أو مقاس؟ تواصل معنا وسيرد عليك شخص حقيقي — عادةً خلال يوم عمل واحد.",
  contactOrderHelp:
    "جهّز رقم طلبك — تجده في صفحة التأكيد بعد إتمام الطلب، ويمكنك متابعة طلبك في أي وقت من [تتبع طلبك](/track). ولأننا نوفر الدفع عند الاستلام، تدفع عند وصول طلبك؛ تواصل معنا إذا أردت تغيير العنوان أو الإلغاء قبل الشحن.",
  faqEyebrow: "مساعدة",
  faqTitle: "الأسئلة الشائعة.",
  faqIntro:
    "كل ما تحتاج معرفته عن الطلب من {storeName}. ما زلت تحتاج مساعدة؟ [تواصل معنا](/contact).",
  termsEyebrow: "قانوني",
  termsTitle: "شروط الخدمة.",
  termsIntro: "أساسيات التسوق من {storeName}. بإتمام الطلب فإنك توافق على هذه الشروط.",
  shippingEyebrow: "السياسات",
  shippingTitle: "الشحن والاسترجاع.",
  shippingIntro: "شروط واضحة وعادلة لتوصيل قطعك إليك — ولحل أي مشكلة إن لم يكن شيء على ما يرام.",
};

export const SITE_TEXT_DEFAULT_FAQ_AR: readonly SiteTextFaqItem[] = [
  {
    question: "هل أحتاج إلى حساب لأطلب؟",
    answer:
      "لا. الطلب من {storeName} لا يحتاج إلى حساب — أضف القطع إلى السلة وأكمل الطلب ببيانات التوصيل والتواصل فقط.",
  },
  {
    question: "كيف أدفع؟",
    answer: "الدفع عند الاستلام: تدفع عند وصول طلبك. يتم تأكيد السعر والمقاسات لحظة إتمام الطلب.",
  },
  {
    question: "كيف تُحفظ سلتي؟",
    answer:
      "سلتك محفوظة على هذا الجهاز، فتجدها حتى إن أغلقت الصفحة. تتم مراجعة الأسعار والمخزون مرة أخرى عند إتمام الطلب، فتطلب دائمًا بالسعر الحالي.",
  },
  {
    question: "متى يُشحن طلبي؟",
    answer:
      "تُجهّز الطلبات عادةً خلال يوم إلى يومي عمل. يختلف موعد التوصيل حسب المحافظة — راجع [الشحن والاسترجاع](/shipping-returns) للتفاصيل.",
  },
  {
    question: "هل يمكنني تعديل طلبي أو إلغاؤه؟",
    answer: "إذا لم يُشحن طلبك بعد، [تواصل معنا](/contact) برقم الطلب وسنبذل ما في وسعنا للمساعدة.",
  },
  {
    question: "ماذا لو نفدت قطعة عند إتمام الطلب؟",
    answer:
      "يتشارك المتجر والموقع المخزون نفسه، لذا قد تنفد القطع المطلوبة بسرعة. إذا نفدت قطعة وهي في سلتك، نخبرك قبل إتمام الطلب.",
  },
];

export const SITE_TEXT_DEFAULT_TERMS_AR: readonly SiteTextSection[] = [
  {
    heading: "الطلبات والأسعار",
    body: "يتم تأكيد جميع الأسعار والتوافر عند إتمام الطلب. إذا تغير السعر أو التوافر قبل قبول طلبك، نعرض لك ذلك قبل إتمام أي شيء.",
  },
  {
    heading: "الدفع",
    body: "تُدفع الطلبات على هذا الموقع عند الاستلام. وتوافق على دفع إجمالي الطلب لمندوب التوصيل عند الاستلام.",
  },
  {
    heading: "استخدام الموقع",
    body: "توافق على استخدام هذا الموقع بشكل قانوني، وعدم التدخل في عمله أو محاولة الوصول إلى بيانات غير مصرح لك بها.",
  },
  {
    heading: "التغييرات",
    body: "قد نحدّث هذه الشروط من وقت لآخر. واستمرارك في استخدام الموقع بعد سريان التغييرات يعني موافقتك على الشروط المعدلة.",
  },
];

export const SITE_TEXT_DEFAULT_SHIPPING_AR: readonly SiteTextSection[] = [
  {
    heading: "الشحن",
    body: "تُجهّز الطلبات خلال يوم إلى يومي عمل. يختلف موعد التوصيل حسب المحافظة، وسيتواصل معك المندوب لترتيب التسليم. ولأن الدفع عند الاستلام، يمكنك معاينة الطرد والدفع للمندوب عند وصوله.\n\n- القاهرة الكبرى والإسكندرية: عادةً من 2 إلى 4 أيام عمل.\n- باقي المحافظات: عادةً من 3 إلى 6 أيام عمل.\n- ستحصل على رقم طلبك في صفحة التأكيد بعد إتمام الطلب.",
  },
  {
    heading: "الدفع عند الاستلام",
    body: "يحصّل المندوب المبلغ عند توصيل طلبك. يُرجى تجهيز إجمالي الطلب. إذا تغير التوافر أو السعر بين الإضافة إلى السلة وإتمام الطلب، نعرض لك ذلك قبل تأكيد الطلب.",
  },
  {
    heading: "الاسترجاع والاستبدال",
    body: "{returnWindow}\n\n- ابدأ الاسترجاع من [تتبع طلبك](/track) برقم الطلب ورقم الموبايل الذي استخدمته. سنتواصل معك لترتيب الاستلام.\n- يُرد المبلغ بعد استلام القطع المرتجعة وفحصها.",
  },
  {
    heading: "تحتاج مساعدة؟",
    body: "[فريق الدعم](/contact) جاهز لمساعدتك في أي سؤال عن الشحن أو الاسترجاع. ويمكنك أيضًا مراجعة [الأسئلة الشائعة](/faq).",
  },
];
