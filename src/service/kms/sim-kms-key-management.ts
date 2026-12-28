import type * as simKmsCommands from "./command/sim-kms-command.types.js";
import type { SimKmsRequestOptions } from "./command/sim-kms-request-options.js";
import { SimKmsCommands, type SimKmsProperties } from "./sim-kms-commands.js";

/**
 * The commands that rotate a key, and those that change what it is called.
 *
 * `SimKms` extends this, and a caller reaches every operation on the one
 * service object the way the real API presents them. They are split off
 * because the facade grows by one method for every operation added.
 */
export abstract class SimKmsKeyManagement {
  protected readonly commands: SimKmsCommands;

  protected constructor(properties: SimKmsProperties) {
    this.commands = new SimKmsCommands(properties);
  }

  /**
   * Handle an EnableKeyRotation Command from the SDK.
   */
  async enableKeyRotation(
    command: simKmsCommands.SimEnableKeyRotationCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimEnableKeyRotationCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rotation.enable(command, options);
  }

  /**
   * Handle a DisableKeyRotation Command from the SDK.
   */
  async disableKeyRotation(
    command: simKmsCommands.SimDisableKeyRotationCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimDisableKeyRotationCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rotation.disable(command, options);
  }

  /**
   * Handle a RotateKeyOnDemand Command from the SDK.
   */
  async rotateKeyOnDemand(
    command: simKmsCommands.SimRotateKeyOnDemandCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimRotateKeyOnDemandCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rotation.rotateNow(command, options);
  }

  /**
   * Handle a GetKeyRotationStatus Command from the SDK.
   */
  async getKeyRotationStatus(
    command: simKmsCommands.SimGetKeyRotationStatusCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimGetKeyRotationStatusCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rotationReports.status(command, options);
  }

  /**
   * Handle a ListKeyRotations Command from the SDK.
   */
  async listKeyRotations(
    command: simKmsCommands.SimListKeyRotationsCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimListKeyRotationsCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rotationReports.list(command, options);
  }

  /**
   * Handle an UpdateKeyDescription Command from the SDK.
   */
  async updateKeyDescription(
    command: simKmsCommands.SimUpdateKeyDescriptionCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimUpdateKeyDescriptionCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.updateDescription.handle(command, options);
  }

  /**
   * Handle an UpdateAlias Command from the SDK.
   */
  async updateAlias(
    command: simKmsCommands.SimUpdateAliasCommand,
    options?: SimKmsRequestOptions,
  ): Promise<simKmsCommands.SimUpdateAliasCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.aliases.update(command, options);
  }
}
