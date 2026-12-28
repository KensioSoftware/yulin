import { SimKmsInvalidSignatureException } from "../../error/sim-kms.error.js";
import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { SimKmsSignedMessage } from "./sim-kms-signed-message.js";
import { SimKmsSigningRequestReader } from "./sim-kms-signing-request.js";
import type {
  SimSignCommand,
  SimSignCommandOutput,
  SimVerifyCommand,
  SimVerifyCommandOutput,
} from "./sign.command.js";

/**
 * The Sign and Verify commands of one simulated KMS scope, which are the
 * operations an asymmetric signing key answers.
 */
export class SimKmsSignCommands {
  private readonly requests: SimKmsSigningRequestReader;
  private readonly message = new SimKmsSignedMessage();

  constructor(properties: SimKmsKeyAccessProperties) {
    this.requests = new SimKmsSigningRequestReader(
      new SimKmsKeyAccess(properties),
    );
  }

  /**
   * Sign a message under a key.
   */
  sign(
    command: SimSignCommand,
    options?: SimKmsRequestOptions,
  ): SimSignCommandOutput {
    const { key, message, algorithm } = this.requests.read(
      "kms:Sign",
      command.input,
      options,
    );

    return {
      $metadata: {},
      KeyId: key.arn,
      Signature: key.sign(message, algorithm),
      SigningAlgorithm: algorithm.name,
    };
  }

  /**
   * Check a signature against a message and a key.
   *
   * A signature that does not check out fails rather than returning false.
   * That is what real KMS does, so a caller that only handles the exception is
   * not left believing an unverified signature was good.
   */
  verify(
    command: SimVerifyCommand,
    options?: SimKmsRequestOptions,
  ): SimVerifyCommandOutput {
    const { key, message, algorithm } = this.requests.read(
      "kms:Verify",
      command.input,
      options,
    );
    const signature = this.message.requireSignature(command.input.Signature);

    if (!key.verify(message, signature, algorithm)) {
      throw new SimKmsInvalidSignatureException(
        `The signature was not verified by key ${key.arn} under ${algorithm.name}`,
      );
    }

    return {
      $metadata: {},
      KeyId: key.arn,
      SignatureValid: true,
      SigningAlgorithm: algorithm.name,
    };
  }
}
