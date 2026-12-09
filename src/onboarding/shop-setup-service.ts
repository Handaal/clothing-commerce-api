import type { AuthorizationContext, AuthorizationService } from "../authorization";
import type { SettingsRepository } from "../settings/repository";
import type { SaveShopSetupStepRequest } from "../contracts/management/shop-setup";
/** Setup reads contain operational settings, staff readiness, catalog and stock facts. Each grant
 * remains independent and must be tenant-wide; a setup screen never widens the caller's authority. */
export class ShopSetupService {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly repository: Pick<
      SettingsRepository,
      "getShopSetup" | "saveShopSetupStep" | "completeShopSetup"
    >,
  ) {}
  private async authorize(context: AuthorizationContext) {
    for (const permissionKey of [
      "settings.read",
      "staff.read",
      "staff.manage",
      "catalog.read",
      "inventory.read",
    ]) {
      await this.authorization.authorize(context, { permissionKey });
    }
    return this.authorization.authorize(context, { permissionKey: "settings.manage" });
  }
  async get(context: AuthorizationContext) {
    return this.repository.getShopSetup(await this.authorize(context));
  }
  async save(context: AuthorizationContext, key: string, input: SaveShopSetupStepRequest) {
    return this.repository.saveShopSetupStep(await this.authorize(context), key, input);
  }
  async complete(context: AuthorizationContext, key: string) {
    return this.repository.completeShopSetup(await this.authorize(context), key);
  }
}
