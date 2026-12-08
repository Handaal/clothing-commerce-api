import { randomUUID } from "node:crypto";

import { createVerifier, matchesSecretCode } from "../accounts/crypto";
import type { CreateBusinessRequest } from "../contracts/management/onboarding";
import { DEFAULT_SCRYPT_PARAMS } from "../pos/offline-pin-crypto";
import { BusinessSetupError } from "./errors";
import type { BusinessSetupRepository } from "./repository";

/**
 * Creates this installation's single business and its owner account (ADR-045). Nobody can be signed in yet,
 * so the one-time setup code is the authority. The database allows exactly one business, whichever app asks.
 */
export class BusinessSetupService {
  constructor(
    private readonly repository: BusinessSetupRepository,
    private readonly setupCode: string | null,
  ) {}
  async status() {
    return { phase: await this.repository.phase() };
  }
  async create(key: string, input: CreateBusinessRequest) {
    if (this.setupCode === null) throw new BusinessSetupError("SETUP_NOT_CONFIGURED");
    const { setupCode, password, pin, ...details } = input;
    if (!matchesSecretCode(setupCode, this.setupCode)) {
      throw new BusinessSetupError("INVALID_SETUP_CODE");
    }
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
