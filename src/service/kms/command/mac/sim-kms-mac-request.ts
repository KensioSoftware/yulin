import type { SimKmsKey } from "../../key/sim-kms-key.js";
import type { SimKmsKeyAccess } from "../authorize/sim-kms-key-access.js";
import { requireSimKmsBytes } from "../sim-kms-bytes.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import type { SimGenerateMacCommandInput } from "./mac.command.js";

/**
 * The largest message GenerateMac and VerifyMac accept.
 */
const maxMessageBytes = 4096;

export interface SimKmsMacRequest {
  readonly key: SimKmsKey;
  readonly message: Uint8Array;
  readonly algorithm: string;
}

/**
 * Reads what GenerateMac and VerifyMac have in common, and authorizes the
 * caller.
 */
export class SimKmsMacRequestReader {
  constructor(private readonly access: SimKmsKeyAccess) {}

  /**
   * Read a request for an action on an HMAC key.
   */
  read(
    action: string,
    input: SimGenerateMacCommandInput,
    options: SimKmsRequestOptions | undefined,
  ): SimKmsMacRequest {
    simKmsRefuseUnsimulated(input);

    const message = requireSimKmsBytes(
      "Message",
      input.Message,
      maxMessageBytes,
    );
    const key = this.access.named(
      action,
      input.KeyId,
      options,
      input.MacAlgorithm === undefined
        ? {}
        : { "kms:MacAlgorithm": input.MacAlgorithm },
    );

    return {
      key,
      message,
      algorithm: key.keySpec.requireMacAlgorithm(input.MacAlgorithm),
    };
  }
}
