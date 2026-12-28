import type { SimKmsKey } from "../../key/sim-kms-key.js";
import type { SimKmsMessage } from "../../key/sim-kms-message.js";
import type { SimKmsSigningAlgorithm } from "../../key/spec/sim-kms-signing-algorithm.js";
import type { SimKmsKeyAccess } from "../authorize/sim-kms-key-access.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import {
  SimKmsSignedMessage,
  simKmsRawMessageType,
} from "./sim-kms-signed-message.js";
import type { SimSignCommandInput } from "./sign.command.js";

export interface SimKmsSigningRequest {
  readonly key: SimKmsKey;
  readonly message: SimKmsMessage;
  readonly algorithm: SimKmsSigningAlgorithm;
}

/**
 * Reads what Sign and Verify have in common, and authorizes the caller.
 */
export class SimKmsSigningRequestReader {
  private readonly message = new SimKmsSignedMessage();

  constructor(private readonly access: SimKmsKeyAccess) {}

  /**
   * Read a request for an action on a signing key.
   */
  read(
    action: string,
    input: SimSignCommandInput,
    options: SimKmsRequestOptions | undefined,
  ): SimKmsSigningRequest {
    simKmsRefuseUnsimulated(input);

    const message = this.message.require(input.Message, input.MessageType);
    const key = this.access.named(action, input.KeyId, options, {
      "kms:MessageType": input.MessageType ?? simKmsRawMessageType,
      ...(input.SigningAlgorithm !== undefined && {
        "kms:SigningAlgorithm": input.SigningAlgorithm,
      }),
    });
    const algorithm = key.keySpec.requireSigningAlgorithm(
      input.SigningAlgorithm,
    );
    this.message.requireDigestFits(message, algorithm);

    return { key, message, algorithm };
  }
}
