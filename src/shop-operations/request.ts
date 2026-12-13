import { z } from "zod";
import { DailySalesQuerySchema } from "../reporting/request";

const dates = { startDate: z.string(), endDate: z.string() };

/** Expense and activity periods follow the same rules as every report (real dates, at most 366 days). */
export const ExpenseQuerySchema = z
  .strictObject(dates)
  .transform((query, issues) => checked(query, issues));
export type ExpenseQuery = z.input<typeof ExpenseQuerySchema>;

export const ActivityQuerySchema = z
  .strictObject({
    ...dates,
    /** Only what deserves a look (money out, mismatches, approvals, changed prices or settings). */
    attention: z
      .union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")])
      .default(false),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).max(200).optional(),
  })
  .transform((query, issues) => ({ ...query, ...checked(query, issues) }));
export type ActivityQuery = z.input<typeof ActivityQuerySchema>;

export const UnstockedQuerySchema = z.strictObject({
  inventoryLocationId: z.uuid(),
  search: z.string().trim().max(200).optional(),
});

export const RegisterQuerySchema = z.strictObject({ registerId: z.uuid() });

function checked(query: { startDate: string; endDate: string }, issues: z.RefinementCtx) {
  const parsed = DailySalesQuerySchema.safeParse({
    startDate: query.startDate,
    endDate: query.endDate,
  });
  if (parsed.success) return parsed.data;
  issues.addIssue({ code: "custom", message: "Choose a period of at most 366 days." });
  return z.NEVER;
}
