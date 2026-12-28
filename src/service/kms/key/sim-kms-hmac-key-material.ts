import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SimKmsKeyMaterial } from "./sim-kms-key-material.js";
import type { SimKmsKeySpec } from "./spec/sim-kms-key-spec.js";

interface SimKmsHmacKeyMaterialProperties {
  readonly keyArn: string;
  readonly keySpec: SimKmsKeySpec;
}

/**
 * The secret of one simulated HMAC KMS key.
 *
 * The secret is as long as the output of the hash, which is the length real
 * KMS generates. A MAC made here is an ordinary HMAC.
 */
export class SimKmsHmacKeyMaterial extends SimKmsKeyMaterial {
  private readonly hashName: string;
  private readonly secret: Uint8Array;

  constructor(properties: SimKmsHmacKeyMaterialProperties) {
    super(properties);

    const bits = properties.keySpec.name.replace("HMAC_", "");
    this.hashName = `sha${bits}`;
    this.secret = randomBytes(Number(bits) / 8);
  }

  /**
   * Generate the MAC of a message.
   */
  override generateMac(message: Uint8Array): Uint8Array {
    return Uint8Array.from(
      createHmac(this.hashName, this.secret).update(message).digest(),
    );
  }

  /**
   * Check a MAC against a message.
   */
  override verifyMac(message: Uint8Array, mac: Uint8Array): boolean {
    const expected = this.generateMac(message);

    return expected.length === mac.length && timingSafeEqual(expected, mac);
  }
}
