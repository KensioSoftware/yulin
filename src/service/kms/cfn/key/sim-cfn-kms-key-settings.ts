import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimKms } from "../../sim-kms.js";
import type { SimCfnKmsKeyProperties } from "./sim-cfn-kms-key-properties.js";

/**
 * Applies the AWS::KMS::Key properties CreateKey has no input for.
 *
 * Real CloudFormation makes the key and then calls the command for each one,
 * and this does the same. A deployment allowed to make keys and not to rotate
 * or disable them is refused here.
 */
export class SimCfnKmsKeySettings {
  constructor(private readonly kms: SimKms) {}

  /**
   * Apply the settings to a key just created.
   *
   * A failure schedules the key for deletion, because the Resource that failed
   * no longer holds the key and deleting the Stack would leave it enabled.
   */
  async apply(
    KeyId: string,
    properties: SimCfnKmsKeyProperties,
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    try {
      await this.rotateAndDisable(KeyId, properties, options);
    } catch (error) {
      await this.discard(KeyId, properties, options);
      throw error;
    }
  }

  /**
   * Rotation comes first, because a disabled key refuses it.
   */
  private async rotateAndDisable(
    KeyId: string,
    properties: SimCfnKmsKeyProperties,
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    if (properties.rotates()) {
      const RotationPeriodInDays = properties.rotationPeriodInDays();
      await this.kms.enableKeyRotation(
        { input: { KeyId, RotationPeriodInDays } },
        options,
      );
    }

    if (!properties.enabled()) {
      await this.kms.disableKey({ input: { KeyId } }, options);
    }
  }

  /**
   * Schedule a key for deletion as the deployment's own caller.
   *
   * A caller refused this too leaves the key behind, as a CloudFormation
   * rollback does. The error that failed the Resource is the one to report.
   */
  private async discard(
    KeyId: string,
    properties: SimCfnKmsKeyProperties,
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    try {
      const PendingWindowInDays = properties.pendingWindowInDays();
      await this.kms.scheduleKeyDeletion(
        { input: { KeyId, PendingWindowInDays } },
        options,
      );
    } catch {
      return;
    }
  }
}
