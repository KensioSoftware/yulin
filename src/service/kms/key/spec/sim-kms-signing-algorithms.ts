import { SimKmsRsaPkcs1DigestScheme } from "../digest/sim-kms-rsa-pkcs1-digest-scheme.js";
import { SimKmsRsaPssDigestScheme } from "../digest/sim-kms-rsa-pss-digest-scheme.js";
import { SimKmsSigningAlgorithm } from "./sim-kms-signing-algorithm.js";

/**
 * The three digests RSA signs with, and the DER prefix PKCS#1 v1.5 puts in
 * front of each, from RFC 8017 section 9.2.
 */
const rsaDigests = [
  { bits: "256", digestInfo: "3031300d060960864801650304020105000420" },
  { bits: "384", digestInfo: "3041300d060960864801650304020205000430" },
  { bits: "512", digestInfo: "3051300d060960864801650304020305000440" },
] as const;

/**
 * Every RSA signing key offers the same six algorithms, in the order KMS lists
 * them: the two padding schemes across the three digests.
 */
export const simKmsRsaSigningAlgorithms: readonly SimKmsSigningAlgorithm[] = [
  ...rsaDigests.map(
    ({ bits }) =>
      new SimKmsSigningAlgorithm({
        name: `RSASSA_PSS_SHA_${bits}`,
        digest: `sha${bits}`,
        digestScheme: new SimKmsRsaPssDigestScheme(`sha${bits}`),
      }),
  ),
  ...rsaDigests.map(
    ({ bits, digestInfo }) =>
      new SimKmsSigningAlgorithm({
        name: `RSASSA_PKCS1_V1_5_SHA_${bits}`,
        digest: `sha${bits}`,
        digestScheme: new SimKmsRsaPkcs1DigestScheme(
          Buffer.from(digestInfo, "hex"),
        ),
      }),
  ),
];
