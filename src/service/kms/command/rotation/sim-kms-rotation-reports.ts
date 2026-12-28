import { SimKmsValidationException } from "../../error/sim-kms.error.js";
import { SimKmsKeyState } from "../../key/sim-kms-key.js";
import type { SimKmsKeyMaterialVersion } from "../../key/rotation/sim-kms-key-material-version.js";
import {
  simKmsKeyById,
  type SimKmsKeyScope,
} from "../key/sim-kms-key-by-id.js";
import { SimKmsPage } from "../sim-kms-page.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type {
  SimGetKeyRotationStatusCommand,
  SimGetKeyRotationStatusCommandOutput,
  SimListKeyRotationsCommand,
  SimListKeyRotationsCommandOutput,
} from "./rotation.command.js";

const pageSize = { byDefault: 100, most: 1000 };

/**
 * The commands that report a key's rotation without changing it.
 */
export class SimKmsRotationReports {
  constructor(private readonly scope: SimKmsKeyScope) {}

  /**
   * Whether a key rotates by itself, and when it next does.
   *
   * A key pending deletion reports false, and goes back to what it had if the
   * deletion is cancelled.
   */
  status(
    { input }: SimGetKeyRotationStatusCommand,
    options?: SimKmsRequestOptions,
  ): SimGetKeyRotationStatusCommandOutput {
    const { keyId, keyState, rotation } = simKmsKeyById(
      this.scope,
      "kms:GetKeyRotationStatus",
      input.KeyId,
      options,
    );
    // Asking for the versions refuses a key whose material cannot rotate.
    rotation.versions();

    const { schedule } = rotation;

    if (schedule === undefined || keyState === SimKmsKeyState.PendingDeletion) {
      return { $metadata: {}, KeyId: keyId, KeyRotationEnabled: false };
    }

    return {
      $metadata: {},
      KeyId: keyId,
      KeyRotationEnabled: true,
      NextRotationDate: new Date(schedule.nextDate),
      RotationPeriodInDays: schedule.period.days,
    };
  }

  /**
   * List the rotations a key has been through, oldest first.
   */
  list(
    { input }: SimListKeyRotationsCommand,
    options?: SimKmsRequestOptions,
  ): SimListKeyRotationsCommandOutput {
    const { keyId, rotation } = simKmsKeyById(
      this.scope,
      "kms:ListKeyRotations",
      input.KeyId,
      options,
    );
    const versions = rotation.versions();
    const page = new SimKmsPage(
      versions.slice(this.versionsLeftOut(input.IncludeKeyMaterial)),
      input,
      pageSize,
    );

    return {
      $metadata: {},
      Rotations: page.items.map((version: SimKmsKeyMaterialVersion) => ({
        KeyId: keyId,
        KeyMaterialId: version.keyMaterialId,
        KeyMaterialState:
          version === versions.at(-1) ? "CURRENT" : "NON_CURRENT",
        ...(version.rotation !== undefined && {
          RotationDate: new Date(version.rotation.date),
          RotationType: version.rotation.type,
        }),
      })),
      ...page.continuation,
    };
  }

  /**
   * How many versions to leave off the front. The first came with the key, and
   * no rotation made it.
   */
  private versionsLeftOut(include = "ROTATIONS_ONLY"): number {
    if (include === "ALL_KEY_MATERIAL") {
      return 0;
    }

    if (include === "ROTATIONS_ONLY") {
      return 1;
    }

    throw new SimKmsValidationException(
      "IncludeKeyMaterial must be ALL_KEY_MATERIAL or ROTATIONS_ONLY",
    );
  }
}
