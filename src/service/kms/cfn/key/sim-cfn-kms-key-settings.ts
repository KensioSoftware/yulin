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
   * Rotation comes first, because a disabled key refuses it.
   */
  async apply(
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
}
