import { createPublicKey, type KeyObject } from "node:crypto";
import { assertNonNullable } from "@kensio/smartass";
import type { SimAws } from "../../../aws/sim-aws.js";

/**
 * Every signing algorithm simulated KMS offers, on a key that offers it, with
 * the hash its name carries.
 */
export const simKmsSigningAlgorithmCases = [
  ["ECC_NIST_P256", "ECDSA_SHA_256", "sha256"],
  ["ECC_NIST_P384", "ECDSA_SHA_384", "sha384"],
  ["ECC_NIST_P521", "ECDSA_SHA_512", "sha512"],
  ["ECC_SECG_P256K1", "ECDSA_SHA_256", "sha256"],
  ["RSA_2048", "RSASSA_PSS_SHA_256", "sha256"],
  ["RSA_2048", "RSASSA_PSS_SHA_384", "sha384"],
  ["RSA_2048", "RSASSA_PSS_SHA_512", "sha512"],
  ["RSA_2048", "RSASSA_PKCS1_V1_5_SHA_256", "sha256"],
  ["RSA_2048", "RSASSA_PKCS1_V1_5_SHA_384", "sha384"],
  ["RSA_2048", "RSASSA_PKCS1_V1_5_SHA_512", "sha512"],
  ["RSA_3072", "RSASSA_PSS_SHA_256", "sha256"],
] as const;

/**
 * Create a signing key, and give its ID.
 */
export async function simKmsSigningKeyId(
  simAws: SimAws,
  KeySpec: string,
): Promise<string> {
  const created = await simAws
    .kms()
    .createKey({ input: { KeySpec, KeyUsage: "SIGN_VERIFY" } });
  assertNonNullable(created.KeyMetadata);

  return created.KeyMetadata.KeyId;
}

/**
 * A key's public key, as a verifier outside the simulation would hold it.
 */
export async function simKmsPublicKeyOf(
  simAws: SimAws,
  KeyId: string,
): Promise<KeyObject> {
  const { PublicKey } = await simAws.kms().getPublicKey({ input: { KeyId } });
  assertNonNullable(PublicKey);

  return createPublicKey({
    key: Buffer.from(PublicKey),
    format: "der",
    type: "spki",
  });
}
