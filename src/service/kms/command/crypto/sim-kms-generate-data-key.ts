import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { randomBytes } from "node:crypto";
import { simKmsSymmetricKeySpecName } from "../../key/spec/sim-kms-key-specs.js";
import type { SimKmsAuthorizer } from "../authorize/sim-kms-authorizer.js";
import {
  SimKmsKeyAccess,
  type SimKmsKeyAccessProperties,
} from "../authorize/sim-kms-key-access.js";
import { simKmsEncryptionConditions } from "../authorize/sim-kms-request-conditions.js";
import { simKmsRefuseUnsimulated } from "../sim-kms-unsimulated-input.js";
import type {
  SimGenerateDataKeyCommand,
  SimGenerateDataKeyCommandOutput,
  SimGenerateDataKeyWithoutPlaintextCommandOutput,
  SimGenerateRandomCommand,
  SimGenerateRandomCommandOutput,
} from "./crypto.command.js";
import { SimKmsDataKeySpec } from "./sim-kms-data-key-spec.js";

/**
 * The commands of one simulated KMS scope that make up random bytes.
 *
 * GenerateDataKey is the envelope encryption primitive, and the answer to
 * Encrypt's 4096 byte limit: the plaintext copy of the data key encrypts the
 * data and is then discarded, while the encrypted copy is stored alongside it
 * so the data key can be recovered through Decrypt later.
 */
export class SimKmsGenerateDataKey {
  private readonly access: SimKmsKeyAccess;
  private readonly authorizer: SimKmsAuthorizer;
  private readonly dataKeySpec = new SimKmsDataKeySpec();

  constructor(properties: SimKmsKeyAccessProperties) {
    this.access = new SimKmsKeyAccess(properties);
    this.authorizer = properties.authorizer;
  }

  /**
   * Generate a data key, returned both in the clear and encrypted.
   */
  handle(
    command: SimGenerateDataKeyCommand,
    options?: SimKmsRequestOptions,
  ): SimGenerateDataKeyCommandOutput {
    return this.dataKey("kms:GenerateDataKey", command, options);
  }

  /**
   * Generate a data key, returned encrypted only.
   *
   * This is for a data key that is stored now and used later. It is authorized
   * as an action of its own, which lets a principal make data keys it cannot
   * read.
   */
  withoutPlaintext(
    command: SimGenerateDataKeyCommand,
    options?: SimKmsRequestOptions,
  ): SimGenerateDataKeyWithoutPlaintextCommandOutput {
    const { Plaintext: _discarded, ...output } = this.dataKey(
      "kms:GenerateDataKeyWithoutPlaintext",
      command,
      options,
    );

    return output;
  }

  /**
   * Generate random bytes, which involve no key at all.
   */
  random(
    command: SimGenerateRandomCommand,
    options?: SimKmsRequestOptions,
  ): SimGenerateRandomCommandOutput {
    simKmsRefuseUnsimulated(command.input);
    const length = this.dataKeySpec.byteCount(command.input.NumberOfBytes);
    this.authorizer.authorizeAccount("kms:GenerateRandom", options);

    return { $metadata: {}, Plaintext: Uint8Array.from(randomBytes(length)) };
  }

  private dataKey(
    action: string,
    { input }: SimGenerateDataKeyCommand,
    options: SimKmsRequestOptions | undefined,
  ): SimGenerateDataKeyCommandOutput {
    simKmsRefuseUnsimulated(input);

    const length = this.dataKeySpec.lengthFor(
      input.KeySpec,
      input.NumberOfBytes,
    );
    const key = this.access.named(
      action,
      input.KeyId,
      options,
      simKmsEncryptionConditions(
        simKmsSymmetricKeySpecName,
        input.EncryptionContext,
      ),
    );
    key.keySpec.requireEncryptionAlgorithm(simKmsSymmetricKeySpecName);

    const dataKey = Uint8Array.from(randomBytes(length));

    return {
      $metadata: {},
      Plaintext: dataKey,
      CiphertextBlob: key.encrypt(dataKey, input.EncryptionContext),
      KeyId: key.arn,
    };
  }
}
