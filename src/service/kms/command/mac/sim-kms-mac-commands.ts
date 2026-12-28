import { SimKmsInvalidMacException } from "../../error/sim-kms.error.js";
import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import { requireSimKmsBytes } from "../sim-kms-bytes.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type {
  SimGenerateMacCommand,
  SimGenerateMacCommandOutput,
  SimVerifyMacCommand,
  SimVerifyMacCommandOutput,
} from "./mac.command.js";
import { SimKmsMacRequestReader } from "./sim-kms-mac-request.js";

/**
 * The largest MAC VerifyMac accepts.
 */
const maxMacBytes = 6144;

/**
 * The GenerateMac and VerifyMac commands of one simulated KMS scope, which are
 * the operations an HMAC key answers.
 */
export class SimKmsMacCommands {
  private readonly requests: SimKmsMacRequestReader;

  constructor(properties: SimKmsKeyAccessProperties) {
    this.requests = new SimKmsMacRequestReader(new SimKmsKeyAccess(properties));
  }

  /**
   * Generate the MAC of a message.
   */
  generate(
    command: SimGenerateMacCommand,
    options?: SimKmsRequestOptions,
  ): SimGenerateMacCommandOutput {
    const { key, message, algorithm } = this.requests.read(
      "kms:GenerateMac",
      command.input,
      options,
    );

    return {
      $metadata: {},
      KeyId: key.arn,
      Mac: key.generateMac(message),
      MacAlgorithm: algorithm,
    };
  }

  /**
   * Check a MAC against a message.
   *
   * A MAC that does not check out fails the request, as a bad signature does
   * for Verify.
   */
  verify(
    command: SimVerifyMacCommand,
    options?: SimKmsRequestOptions,
  ): SimVerifyMacCommandOutput {
    const mac = requireSimKmsBytes("Mac", command.input.Mac, maxMacBytes);
    const { key, message, algorithm } = this.requests.read(
      "kms:VerifyMac",
      command.input,
      options,
    );

    if (!key.verifyMac(message, mac)) {
      throw new SimKmsInvalidMacException(
        `The MAC was not verified by key ${key.arn} under ${algorithm}`,
      );
    }

    return {
      $metadata: {},
      KeyId: key.arn,
      MacValid: true,
      MacAlgorithm: algorithm,
    };
  }
}
