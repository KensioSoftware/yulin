import type { BackgroundScheduler } from "../../util/background/background.js";
import type { SimSecretsManagerCommandHandlers } from "./command/sim-secrets-manager-command-handlers.js";
import type * as simSecretsManagerCommands from "./command/sim-secrets-manager-command.types.js";
import type { SimSecretsManagerRequestOptions } from "./sim-secrets-manager.js";

/**
 * The operations on how a simulated secret is kept.
 *
 * They cover rotation, resource policies, tags and password generation.
 * Reading and writing secrets is on SimSecretsManager.
 */
export abstract class SimSecretsManagerAdministration {
  protected abstract readonly commands: SimSecretsManagerCommandHandlers;
  protected abstract readonly background: BackgroundScheduler;

  /**
   * Handle a RotateSecret Command from the SDK.
   */
  async rotateSecret(
    command: simSecretsManagerCommands.SimRotateSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimRotateSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.rotation.rotate(command, options);
  }

  /**
   * Handle a CancelRotateSecret Command from the SDK.
   */
  async cancelRotateSecret(
    command: simSecretsManagerCommands.SimCancelRotateSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimRotateSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.rotation.cancel(command, options);
  }

  /**
   * Handle a GetRandomPassword Command from the SDK.
   */
  async getRandomPassword(
    command: simSecretsManagerCommands.SimGetRandomPasswordCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimGetRandomPasswordCommandOutput> {
    await this.background.sequence();
    return this.commands.password.handle(command, options);
  }

  /**
   * Handle a PutResourcePolicy Command from the SDK.
   */
  async putResourcePolicy(
    command: simSecretsManagerCommands.SimPutSecretPolicyCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimSecretPolicyCommandOutput> {
    await this.background.sequence();
    return this.commands.policy.put(command, options);
  }

  /**
   * Handle a GetResourcePolicy Command from the SDK.
   */
  async getResourcePolicy(
    command: simSecretsManagerCommands.SimSecretPolicyCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimGetSecretPolicyCommandOutput> {
    await this.background.sequence();
    return this.commands.policy.get(command, options);
  }

  /**
   * Handle a DeleteResourcePolicy Command from the SDK.
   */
  async deleteResourcePolicy(
    command: simSecretsManagerCommands.SimSecretPolicyCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimSecretPolicyCommandOutput> {
    await this.background.sequence();
    return this.commands.policy.delete(command, options);
  }

  /**
   * Handle a ValidateResourcePolicy Command from the SDK.
   */
  async validateResourcePolicy(
    command: simSecretsManagerCommands.SimValidateSecretPolicyCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimValidateSecretPolicyCommandOutput> {
    await this.background.sequence();
    return this.commands.policy.validate(command, options);
  }

  /**
   * Handle a TagResource Command from the SDK.
   */
  async tagResource(
    command: simSecretsManagerCommands.SimTagSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimTagSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.tag.tag(command, options);
  }

  /**
   * Handle an UntagResource Command from the SDK.
   */
  async untagResource(
    command: simSecretsManagerCommands.SimUntagSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimTagSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.tag.untag(command, options);
  }
}
