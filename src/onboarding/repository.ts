import { createDatabaseClient, type DatabaseClient, type DatabaseConfiguration } from "../database";
import type { StoredVerifier } from "../accounts/crypto";
import {
  CreateBusinessResponseSchema,
  InstallationPhaseSchema,
  type CreateBusinessRequest,
  type CreateBusinessResponse,
  type InstallationPhase,
} from "../contracts/management/onboarding";
import { StorefrontSiteSchema, type StorefrontSite } from "../contracts/storefront/site";
import { businessSetupDatabaseError } from "./errors";

export type InstallationInput = Omit<CreateBusinessRequest, "activationKey" | "password" | "pin">;

export interface BusinessSetupRepository {
  phase(): Promise<InstallationPhase>;
  create(
    key: string,
    input: InstallationInput,
    account: { subject: string; pin: StoredVerifier; password: StoredVerifier },
  ): Promise<CreateBusinessResponse>;
  /** The business linked to the website by the first completed shop setup. */
  storefrontSite(): Promise<StorefrontSite["site"]>;
}
class PostgresBusinessSetupRepository implements BusinessSetupRepository {
  constructor(private readonly client: DatabaseClient) {}
  private async call(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.client.schema("settings_private").rpc(name, args);
    if (error) throw businessSetupDatabaseError(error);
    return data;
  }
  async phase() {
    return InstallationPhaseSchema.parse(await this.call("installation_phase"));
  }
  async create(
    key: string,
    input: InstallationInput,
    account: { subject: string; pin: StoredVerifier; password: StoredVerifier },
  ) {
    return CreateBusinessResponseSchema.parse(
      await this.call("create_installation", {
        p_key: key,
        p_input: input,
        p_subject: account.subject,
        p_pin: account.pin,
        p_password: account.password,
      }),
    );
  }
  async storefrontSite() {
    return StorefrontSiteSchema.parse({ site: await this.call("storefront_site_context") }).site;
  }
}
export function createBusinessSetupRepository(
  configuration: DatabaseConfiguration,
): BusinessSetupRepository {
  return new PostgresBusinessSetupRepository(createDatabaseClient(configuration));
}
