import { z } from "zod";

import { IsoDateTimeSchema } from "./common/serialization";

/**
 * The platform's own accounts (ADR-045): one username per person, with a PIN for tills (`contracts/pos`) and,
 * for people who use Admin Mobile, a password.
 */
export const ACCOUNT_PASSWORD_MIN_LENGTH = 10;
export const AccountPasswordSchema = z
  .string()
  .min(ACCOUNT_PASSWORD_MIN_LENGTH, "Use at least 10 characters.")
  .max(200);
export const AccountUsernameSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{1,30}$/, "Use 2–31 small letters, digits, . _ or -");

const usernameInput = z.string().trim().min(1).max(64);
const passwordInput = z.string().min(1).max(200);

export const AccountLoginRequestSchema = z
  .object({ username: usernameInput, password: passwordInput })
  .strict();
export const AccountLoginResponseSchema = z
  .object({
    accessToken: z.string().min(1),
    expiresAt: IsoDateTimeSchema,
    account: z
      .object({
        tenantId: z.uuid(),
        membershipId: z.uuid(),
        username: z.string().min(1),
        displayName: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export const AccountRecoverRequestSchema = z
  .object({
    username: usernameInput,
    recoveryCode: z.string().trim().min(1).max(100),
    newPassword: AccountPasswordSchema,
  })
  .strict();
export const ChangePasswordRequestSchema = z
  .object({ currentPassword: passwordInput, newPassword: AccountPasswordSchema })
  .strict();
export const CreateRecoveryCodeRequestSchema = z.object({ password: passwordInput }).strict();
/** Shown once. Only a one-way hash is kept, and asking for a new code cancels the previous one. */
export const RecoveryCodeSchema = z.object({ recoveryCode: z.string().min(1) }).strict();
/** `null` takes away Admin Mobile access; the person's PIN and roles stay as they are. */
export const SetMemberPasswordRequestSchema = z
  .object({ password: AccountPasswordSchema.nullable() })
  .strict();
export const AccountDoneSchema = z.object({ ok: z.literal(true) }).strict();

export type AccountLoginRequest = z.infer<typeof AccountLoginRequestSchema>;
export type AccountLoginResponse = z.infer<typeof AccountLoginResponseSchema>;
export type AccountRecoverRequest = z.infer<typeof AccountRecoverRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type CreateRecoveryCodeRequest = z.infer<typeof CreateRecoveryCodeRequestSchema>;
export type RecoveryCode = z.infer<typeof RecoveryCodeSchema>;
export type SetMemberPasswordRequest = z.infer<typeof SetMemberPasswordRequestSchema>;
export type AccountDone = z.infer<typeof AccountDoneSchema>;
