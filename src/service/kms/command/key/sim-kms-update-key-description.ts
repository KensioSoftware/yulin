import { SimKmsValidationException } from "../../error/sim-kms.error.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type {
  SimUpdateKeyDescriptionCommand,
  SimUpdateKeyDescriptionCommandOutput,
} from "./key.command.js";
import {
  simKmsChangeableKey,
  type SimKmsKeyScope,
} from "./sim-kms-key-by-id.js";

const maxLength = 8192;

/**
 * The UpdateKeyDescription command of one simulated KMS scope.
 */
export class SimKmsUpdateKeyDescription {
  constructor(private readonly scope: SimKmsKeyScope) {}

  /**
   * Describe a key differently.
   */
  handle(
    { input }: SimUpdateKeyDescriptionCommand,
    options?: SimKmsRequestOptions,
  ): SimUpdateKeyDescriptionCommandOutput {
    const { Description: description } = input;

    if (typeof description !== "string" || description.length > maxLength) {
      throw new SimKmsValidationException(
        `Description is required, and holds at most ${String(maxLength)} characters`,
      );
    }

    simKmsChangeableKey(
      this.scope,
      "kms:UpdateKeyDescription",
      input.KeyId,
      options,
    ).description = description;

    return { $metadata: {} };
  }
}
