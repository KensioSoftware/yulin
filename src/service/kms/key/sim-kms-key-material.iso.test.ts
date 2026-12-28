import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimKmsCiphertextBlob } from "./sim-kms-ciphertext-blob.js";
import { SimKmsSigningKeyMaterial } from "./sim-kms-signing-key-material.js";
import { SimKmsSymmetricKeyMaterial } from "./sim-kms-symmetric-key-material.js";
import { simKmsSymmetricKeySpec } from "./spec/sim-kms-key-specs.js";
import { simKmsKeySpecs } from "./spec/sim-kms-key-specs.js";
import type { SimKmsKeySpec } from "./spec/sim-kms-key-spec.js";
import type { SimKmsSigningAlgorithm } from "./spec/sim-kms-signing-algorithm.js";
import { SimKmsInvalidKeyUsageException } from "../error/sim-kms.error.js";
import { assertNonNullable } from "@kensio/smartass";

const keyArn = "arn:aws:kms:eu-west-2:123456789012:key/a-key";
const message = { bytes: new Uint8Array([1]), isDigest: false };

function ecdsa(): SimKmsSigningAlgorithm {
  return signingKeySpec().requireSigningAlgorithm("ECDSA_SHA_256");
}

function signingKeySpec(): SimKmsKeySpec {
  const keySpec = simKmsKeySpecs.get("ECC_NIST_P256");
  assertNonNullable(keySpec);

  return keySpec;
}

function symmetricMaterial(): SimKmsSymmetricKeyMaterial {
  return new SimKmsSymmetricKeyMaterial({
    keyArn,
    keySpec: simKmsSymmetricKeySpec,
    blob: new SimKmsCiphertextBlob(),
  });
}

function signingMaterial(): SimKmsSigningKeyMaterial {
  return new SimKmsSigningKeyMaterial({ keyArn, keySpec: signingKeySpec() });
}

/**
 * The key spec refuses most of these before the material is ever asked, so
 * these cover the material's own answer directly. It is the last line rather
 * than the first, and a key material that quietly did the wrong thing here
 * would be the worst kind of bug to have.
 */
describe("KMS key material by key usage", () => {
  it("refuses to sign with symmetric key material", () => {
    // Given symmetric AES key material.
    // When it is asked to sign, then it refuses for its key usage.
    const error = assertThrowsError(() =>
      symmetricMaterial().sign(message, ecdsa()),
    );

    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
    assertStringIncludes(error.message, "Sign cannot be used with key");
  });

  it("refuses to verify with symmetric key material", () => {
    // Given symmetric AES key material.
    // When it is asked to verify, then it refuses.
    const error = assertThrowsError(() =>
      symmetricMaterial().verify(message, new Uint8Array([2]), ecdsa()),
    );

    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
  });

  it("refuses to decrypt with signing key material", () => {
    // Given an asymmetric key pair.
    // When it is asked to decrypt, then it refuses.
    const error = assertThrowsError(() =>
      signingMaterial().decrypt(
        new Uint8Array(1),
        undefined,
        "SYMMETRIC_DEFAULT",
      ),
    );

    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
    assertStringIncludes(error.message, "Decrypt cannot be used with key");
  });

  it("refuses to encrypt with signing key material", () => {
    // Given an asymmetric signing key pair.
    // When it is asked to encrypt, then it refuses.
    const error = assertThrowsError(() =>
      signingMaterial().encrypt(
        new Uint8Array(1),
        undefined,
        "SYMMETRIC_DEFAULT",
      ),
    );

    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
    assertStringIncludes(error.message, "Encrypt cannot be used with key");
  });

  it("refuses a MAC from symmetric key material", () => {
    // Given symmetric AES key material.
    const material = symmetricMaterial();

    // When it is asked to generate and to verify a MAC.
    const generating = assertThrowsError(() =>
      material.generateMac(new Uint8Array([1])),
    );
    const verifying = assertThrowsError(() =>
      material.verifyMac(new Uint8Array([1]), new Uint8Array([2])),
    );

    // Then it refuses both for its key usage.
    assertStringIncludes(generating.message, "GenerateMac cannot be used");
    assertStringIncludes(verifying.message, "VerifyMac cannot be used");
  });
});
