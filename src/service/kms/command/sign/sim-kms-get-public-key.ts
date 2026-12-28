import { simKmsListedAlgorithms } from "../../key/sim-kms-key-metadata.js";
import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import type {
  SimGetPublicKeyCommand,
  SimGetPublicKeyCommandOutput,
} from "./sign.command.js";

/**
 * The GetPublicKey command, which answers for any key pair whether it signs or
 * encrypts.
 */
export class SimKmsGetPublicKey {
  private readonly access: SimKmsKeyAccess;

  constructor(properties: SimKmsKeyAccessProperties) {
    this.access = new SimKmsKeyAccess(properties);
  }

  /**
   * Get a key's public key.
   */
  handle(
    command: SimGetPublicKeyCommand,
    options?: SimKmsRequestOptions,
  ): SimGetPublicKeyCommandOutput {
    simKmsRefuseUnsimulated(command.input);
    const key = this.access.named(
      "kms:GetPublicKey",
      command.input.KeyId,
      options,
    );
    const keySpec = key.keySpec;

    return {
      $metadata: {},
      KeyId: key.arn,
      PublicKey: key.publicKeyDer(),
      KeySpec: keySpec.name,
      CustomerMasterKeySpec: keySpec.name,
      KeyUsage: keySpec.keyUsage,
      EncryptionAlgorithms: simKmsListedAlgorithms(
        keySpec.encryptionAlgorithms,
      ),
      SigningAlgorithms: simKmsListedAlgorithms(
        keySpec.signingAlgorithmNames(),
      ),
    };
  }
}
