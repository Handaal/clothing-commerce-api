import { z } from "zod";

import { IsoDateTimeSchema } from "./common/serialization";
import { PosPinSchema } from "./pos";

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

/**
 * ADR-049 forgotten till PIN. The recovery code sets a new PIN; it is used up and a new code comes back, shown
 * once, so the person is never left without one.
 */
export const PinRecoverRequestSchema = z
  .object({
    username: usernameInput,
    recoveryCode: z.string().trim().min(1).max(100),
    newPin: PosPinSchema,
  })
  .strict();
/** A manager at the till sets a new PIN for someone on the sign-in screen, with their own username + PIN. */
export const SignInPinResetRequestSchema = z
  .object({
    managerUsername: usernameInput,
    managerPin: PosPinSchema,
    username: usernameInput,
    newPin: PosPinSchema,
  })
  .strict();
/**
 * The owner's last resort (ADR-049): the till shows a request code, Shifted signs it, and the signed rescue key
 * sets a new PIN and a new recovery code. Any username gets a request code; only an owner's ever works.
 */
export const OwnerRescueCodeRequestSchema = z.object({ username: usernameInput }).strict();
export const OwnerRescueCodeSchema = z
  .object({ requestCode: z.string().regex(/^[A-Z2-7]{5}(-[A-Z2-7]{5}){3}$/) })
  .strict();
export const OwnerRescueRequestSchema = z
  .object({
    username: usernameInput,
    rescueKey: z.string().trim().min(1).max(2000),
    newPin: PosPinSchema,
  })
  .strict();

export type AccountLoginRequest = z.infer<typeof AccountLoginRequestSchema>;
export type AccountLoginResponse = z.infer<typeof AccountLoginResponseSchema>;
export type AccountRecoverRequest = z.infer<typeof AccountRecoverRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type CreateRecoveryCodeRequest = z.infer<typeof CreateRecoveryCodeRequestSchema>;
export type RecoveryCode = z.infer<typeof RecoveryCodeSchema>;
export type SetMemberPasswordRequest = z.infer<typeof SetMemberPasswordRequestSchema>;
export type AccountDone = z.infer<typeof AccountDoneSchema>;
export type PinRecoverRequest = z.infer<typeof PinRecoverRequestSchema>;
export type SignInPinResetRequest = z.infer<typeof SignInPinResetRequestSchema>;
export type OwnerRescueCodeRequest = z.infer<typeof OwnerRescueCodeRequestSchema>;
export type OwnerRescueCode = z.infer<typeof OwnerRescueCodeSchema>;
export type OwnerRescueRequest = z.infer<typeof OwnerRescueRequestSchema>;
