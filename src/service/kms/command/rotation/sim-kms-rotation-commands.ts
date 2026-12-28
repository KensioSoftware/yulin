import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimKmsKeyRotationTimer } from "../../key/rotation/sim-kms-key-rotation-timer.js";
import { SimKmsRotationPeriod } from "../../key/rotation/sim-kms-rotation-period.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type { SimKmsKeyScope } from "../key/sim-kms-key-by-id.js";
import type {
  SimDisableKeyRotationCommand,
  SimDisableKeyRotationCommandOutput,
  SimEnableKeyRotationCommand,
  SimEnableKeyRotationCommandOutput,
  SimRotateKeyOnDemandCommand,
  SimRotateKeyOnDemandCommandOutput,
} from "./rotation.command.js";
import { simKmsRotatableKey } from "./sim-kms-rotatable-key.js";

interface SimKmsRotationCommandsProperties extends SimKmsKeyScope {
  readonly timer: SimKmsKeyRotationTimer;
  readonly clock: SimClock;
}

/**
 * The commands that rotate a key's material, or say when it rotates.
 *
 * Each one takes a customer managed symmetric key that is enabled. An AWS
 * managed key rotates every year and takes no say in it.
 */
export class SimKmsRotationCommands {
  constructor(private readonly properties: SimKmsRotationCommandsProperties) {}

  /**
   * Rotate a key by itself from now on, or change how often it does.
   *
   * The period reaches IAM as a condition value. A request without one
   * supplies the default, as KMS does for a parameter left out.
   */
  enable(
    { input }: SimEnableKeyRotationCommand,
    options?: SimKmsRequestOptions,
  ): SimEnableKeyRotationCommandOutput {
    const period = new SimKmsRotationPeriod(input.RotationPeriodInDays);
    const key = simKmsRotatableKey(
      this.properties,
      "kms:EnableKeyRotation",
      input.KeyId,
      {
        ...options,
        requestConditions: {
          ...options?.requestConditions,
          "kms:RotationPeriodInDays": period.days,
        },
      },
    );
    this.properties.timer.start(key, period);

    return { $metadata: {} };
  }

  /**
   * Stop rotating a key by itself. Material it has rotated to stays.
   */
  disable(
    { input }: SimDisableKeyRotationCommand,
    options?: SimKmsRequestOptions,
  ): SimDisableKeyRotationCommandOutput {
    const key = simKmsRotatableKey(
      this.properties,
      "kms:DisableKeyRotation",
      input.KeyId,
      options,
    );
    key.rotation.schedule = undefined;

    return { $metadata: {} };
  }

  /**
   * Rotate a key now.
   *
   * Real KMS does it in the background a moment later. Here the rotation has
   * happened by the time the command answers.
   */
  rotateNow(
    { input }: SimRotateKeyOnDemandCommand,
    options?: SimKmsRequestOptions,
  ): SimRotateKeyOnDemandCommandOutput {
    const key = simKmsRotatableKey(
      this.properties,
      "kms:RotateKeyOnDemand",
      input.KeyId,
      options,
    );
    key.rotation.rotateOnDemand(this.properties.clock.now());

    return { $metadata: {}, KeyId: key.keyId };
  }
}
