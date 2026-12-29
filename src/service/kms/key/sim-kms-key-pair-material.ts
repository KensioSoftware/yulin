import { generateKeyPairSync } from "node:crypto";
import type { SimKmsKeyPair } from "./digest/sim-kms-digest-scheme.js";
import { SimKmsKeyMaterial } from "./sim-kms-key-material.js";
import type { SimKmsKeySpec } from "./spec/sim-kms-key-spec.js";

interface SimKmsKeyPairMaterialProperties {
  readonly keyArn: string;
  readonly keySpec: SimKmsKeySpec;
}

/**
 * The key pair of one simulated asymmetric KMS key, whatever it is used for.
 *
 * The private key never leaves, the same as the AES bytes of a symmetric key.
 */
export abstract class SimKmsKeyPairMaterial extends SimKmsKeyMaterial {
  private readonly spec: SimKmsKeySpec;
  private heldKeyPair: SimKmsKeyPair | undefined;

  constructor(properties: SimKmsKeyPairMaterialProperties) {
    super(properties);

    this.spec = properties.keySpec;
  }

  /**
   * The key pair, generated when something first needs it.
   *
   * A 4096-bit RSA pair takes hundreds of milliseconds, and a deployed stack
   * can declare keys that a test never signs or encrypts with.
   */
  protected get keyPair(): SimKmsKeyPair {
    this.heldKeyPair ??= generateSimKmsKeyPair(this.spec);

    return this.heldKeyPair;
  }

  /**
   * This key's public key, as DER SubjectPublicKeyInfo.
   *
   * That is the encoding real GetPublicKey returns, so a caller can hand the
   * bytes straight to any other implementation without knowing they came from
   * a simulator.
   */
  override publicKeyDer(): Uint8Array {
    return Uint8Array.from(
      this.keyPair.publicKey.export({ type: "spki", format: "der" }),
    );
  }
}

/**
 * Generate the key pair a key spec calls for.
 *
 * Kept out of the class so the spec-to-Node translation is one expression
 * rather than a branch inside a constructor.
 */
function generateSimKmsKeyPair(keySpec: SimKmsKeySpec): SimKmsKeyPair {
  const parameters = keySpec.keyPairParameters();

  if (parameters.type === "ec") {
    return generateKeyPairSync("ec", { namedCurve: parameters.namedCurve });
  }

  return generateKeyPairSync("rsa", {
    modulusLength: parameters.modulusLength,
  });
}
