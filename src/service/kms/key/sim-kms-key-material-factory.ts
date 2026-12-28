import type { SimKmsCiphertextBlob } from "./sim-kms-ciphertext-blob.js";
import { SimKmsRotatingKeyMaterial } from "./rotation/sim-kms-rotating-key-material.js";
import type { SimKmsKeyMaterial } from "./sim-kms-key-material.js";
import { SimKmsHmacKeyMaterial } from "./sim-kms-hmac-key-material.js";
import { SimKmsRsaEncryptionKeyMaterial } from "./sim-kms-rsa-encryption-key-material.js";
import { SimKmsSigningKeyMaterial } from "./sim-kms-signing-key-material.js";
import { SimKmsSymmetricKeyMaterial } from "./sim-kms-symmetric-key-material.js";
import { SimKmsKeyUsage, type SimKmsKeySpec } from "./spec/sim-kms-key-spec.js";

interface SimKmsMakeKeyMaterialProperties {
  readonly keyArn: string;
  readonly keySpec: SimKmsKeySpec;
  readonly blob: SimKmsCiphertextBlob;
}

/**
 * Make the key material a key spec calls for: an AES key, an HMAC secret or a
 * key pair.
 *
 * Which of them a spec means is the only thing the key factory would have
 * to know about key material, so it lives here instead and the factory stays
 * about assembling a key.
 */
export function makeSimKmsKeyMaterial(
  properties: SimKmsMakeKeyMaterialProperties,
): SimKmsKeyMaterial {
  const { keyArn, keySpec } = properties;

  if (keySpec.keyUsage === SimKmsKeyUsage.SignVerify) {
    return new SimKmsSigningKeyMaterial({ keyArn, keySpec });
  }

  if (keySpec.keyUsage === SimKmsKeyUsage.GenerateVerifyMac) {
    return new SimKmsHmacKeyMaterial({ keyArn, keySpec });
  }

  if (keySpec.isAsymmetric) {
    return new SimKmsRsaEncryptionKeyMaterial({ keyArn, keySpec });
  }

  return new SimKmsRotatingKeyMaterial({
    keyArn,
    keySpec,
    make: () =>
      new SimKmsSymmetricKeyMaterial({
        keyArn,
        keySpec,
        blob: properties.blob,
      }),
  });
}
