import { z } from "zod";

const ReceiptTextSchema = z.string().trim().max(300);
const on = z.boolean().default(true);

/**
 * The business's printed-receipt design (SDK 0.66): texts in both languages and which lines print. One
 * design per business, shared by every till and edited from the POS or Admin Mobile. Every field has a
 * default, so `{}` is a complete design. Printer connections are per till and never stored here.
 */
export const ReceiptDesignSchema = z.object({
  headerNote: ReceiptTextSchema.default(""),
  headerNoteAr: ReceiptTextSchema.default(""),
  /** Empty = the branch's own receiptFooter prints. */
  footerNote: ReceiptTextSchema.default(""),
  footerNoteAr: ReceiptTextSchema.default(""),
  showLogo: on,
  showBranch: on,
  showAddress: on,
  showPhone: on,
  showTaxNumber: on,
  showOrderNumber: on,
  showDateTime: on,
  showCashier: on,
  showCustomer: on,
  /** Size / colour under each item. */
  showItemDetails: on,
  showSku: z.boolean().default(false),
  /** Order number as a scannable barcode, for returns. */
  showBarcode: on,
  /**
   * SDK 0.71: print the VAT included in the total (prices include VAT). Off by default; only for a shop
   * registered for VAT. `taxRatePercent` is the rate, e.g. 14.
   */
  showTaxLines: z.boolean().default(false),
  taxRatePercent: z.number().min(0).max(100).default(0),
  /** Print automatically when a sale completes; off = the cashier prints when asked. */
  printOnSale: on,
});
export type ReceiptDesign = z.infer<typeof ReceiptDesignSchema>;
