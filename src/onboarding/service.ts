import { randomUUID } from "node:crypto";

import { createVerifier } from "../accounts/crypto";
import type { CreateBusinessRequest } from "../contracts/management/onboarding";
import { DEFAULT_SCRYPT_PARAMS } from "../pos/offline-pin-crypto";
import { BusinessSetupError } from "./errors";
import type { BusinessSetupRepository } from "./repository";

/** Checks and saves the shop's activation key (src/licensing). */
export interface ShopActivation {
  isValid(key: string): boolean;
  activate(key: string): void;
}

/**
 * Creates this installation's single business and its owner account (ADR-045). Nobody can be signed in yet,
 * so the activation key Shifted made for this computer is the authority (SDK 0.72; it replaced the setup
 * code), and creating the business also activates the shop. The database allows exactly one business,
 * whichever app asks.
 */
export class BusinessSetupService {
  constructor(
    private readonly repository: BusinessSetupRepository,
    private readonly activation: ShopActivation,
  ) {}
  async status() {
    return { phase: await this.repository.phase() };
  }
  async create(key: string, input: CreateBusinessRequest) {
    const { activationKey, password, pin, ...details } = input;
    if (!this.activation.isValid(activationKey)) {
      throw new BusinessSetupError("INVALID_ACTIVATION_KEY");
    }
    // Saved first: a valid key for this computer is harmless to keep even if the business already exists.
    this.activation.activate(activationKey);
    return this.repository.create(key, details, {
      // Server-minted; a client can never choose which identity it becomes.
      subject: randomUUID(),
      pin: await createVerifier(pin, DEFAULT_SCRYPT_PARAMS),
      password: await createVerifier(password),
    });
  }
  /** Public: the linked shop's IDs only, the same context every public storefront read already takes. */
  storefrontSite() {
    return this.repository.storefrontSite();
  }
}
