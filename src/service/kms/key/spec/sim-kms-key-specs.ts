import { SimKmsEcdsaDigestScheme } from "../digest/sim-kms-ecdsa-digest-scheme.js";
import { SimKmsKeySpec, SimKmsKeyUsage } from "./sim-kms-key-spec.js";
import { SimKmsSigningAlgorithm } from "./sim-kms-signing-algorithm.js";
import { simKmsRsaSigningAlgorithms } from "./sim-kms-signing-algorithms.js";

/**
 * The symmetric encryption spec, which is what a key gets when a request names
 * no spec at all.
 */
export const simKmsSymmetricKeySpecName = "SYMMETRIC_DEFAULT";

/**
 * The symmetric encryption key spec itself, which several call sites need
 * directly because it is the default a key gets.
 */
export const simKmsSymmetricKeySpec = new SimKmsKeySpec({
  name: simKmsSymmetricKeySpecName,
  keyUsage: SimKmsKeyUsage.EncryptDecrypt,
  encryptionAlgorithms: [simKmsSymmetricKeySpecName],
});

interface SimKmsCurve {
  readonly name: string;
  readonly namedCurve: string;

  /**
   * The order of the curve's base point, from FIPS 186-5 and SEC 2.
   */
  readonly order: bigint;

  /**
   * The size of the SHA-2 digest the curve signs with.
   */
  readonly digestBits: "256" | "384" | "512";
}

const curves: readonly SimKmsCurve[] = [
  {
    name: "ECC_NIST_P256",
    namedCurve: "prime256v1",
    order:
      0xff_ff_ff_ff_00_00_00_00_ff_ff_ff_ff_ff_ff_ff_ff_bc_e6_fa_ad_a7_17_9e_84_f3_b9_ca_c2_fc_63_25_51n,
    digestBits: "256",
  },
  {
    name: "ECC_NIST_P384",
    namedCurve: "secp384r1",
    order:
      0xff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_c7_63_4d_81_f4_37_2d_df_58_1a_0d_b2_48_b0_a7_7a_ec_ec_19_6a_cc_c5_29_73n,
    digestBits: "384",
  },
  {
    name: "ECC_NIST_P521",
    namedCurve: "secp521r1",
    order:
      0x01_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_fa_51_86_87_83_bf_2f_96_6b_7f_cc_01_48_f7_09_a5_d0_3b_b5_c9_b8_89_9c_47_ae_bb_6f_b7_1e_91_38_64_09n,
    digestBits: "512",
  },
  // secp256k1 signs with SHA-256, the same as the P-256 curve above.
  {
    name: "ECC_SECG_P256K1",
    namedCurve: "secp256k1",
    order:
      0xff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_ff_fe_ba_ae_dc_e6_af_48_a0_3b_bf_d2_5e_8c_d0_36_41_41n,
    digestBits: "256",
  },
];

/**
 * An ECC key offers exactly one signing algorithm, the one paired with its
 * curve.
 */
const eccKeySpecs = curves.map(
  ({ name, namedCurve, order, digestBits }) =>
    new SimKmsKeySpec({
      name,
      keyUsage: SimKmsKeyUsage.SignVerify,
      keyPair: { type: "ec", namedCurve },
      signingAlgorithms: [
        new SimKmsSigningAlgorithm({
          name: `ECDSA_SHA_${digestBits}`,
          digest: `sha${digestBits}`,
          digestScheme: new SimKmsEcdsaDigestScheme(namedCurve, order),
        }),
      ],
    }),
);

const rsaModulusLengths = [2048, 3072, 4096];

const rsaSigningKeySpecs = rsaModulusLengths.map(
  (modulusLength) =>
    new SimKmsKeySpec({
      name: `RSA_${String(modulusLength)}`,
      keyUsage: SimKmsKeyUsage.SignVerify,
      keyPair: { type: "rsa", modulusLength },
      signingAlgorithms: simKmsRsaSigningAlgorithms,
    }),
);

const rsaEncryptionKeySpecs = rsaModulusLengths.map(
  (modulusLength) =>
    new SimKmsKeySpec({
      name: `RSA_${String(modulusLength)}`,
      keyUsage: SimKmsKeyUsage.EncryptDecrypt,
      keyPair: { type: "rsa", modulusLength },
      encryptionAlgorithms: ["RSAES_OAEP_SHA_1", "RSAES_OAEP_SHA_256"],
    }),
);

/**
 * An HMAC key offers the one MAC algorithm its size names.
 */
const hmacKeySpecs = ["224", "256", "384", "512"].map(
  (bits) =>
    new SimKmsKeySpec({
      name: `HMAC_${bits}`,
      keyUsage: SimKmsKeyUsage.GenerateVerifyMac,
      macAlgorithms: [`HMAC_SHA_${bits}`],
    }),
);

/**
 * Every key spec this simulation models, by the name AWS gives it.
 *
 * An RSA name is shared by a signing spec and an encryption one, and this
 * holds the signing one. `simKmsKeySpecFor` tells the two apart.
 *
 * Real KMS also offers key agreement, SM2, Edwards curve and post-quantum
 * specs. Those are absent rather than listed, so `CreateKey` refuses them: a
 * key that cannot do what its spec says it does would be worse than no key at
 * all.
 */
export const simKmsKeySpecs: ReadonlyMap<string, SimKmsKeySpec> = new Map(
  [
    simKmsSymmetricKeySpec,
    ...eccKeySpecs,
    ...rsaSigningKeySpecs,
    ...hmacKeySpecs,
  ].map((keySpec) => [keySpec.name, keySpec]),
);

const everyKeySpec = [...simKmsKeySpecs.values(), ...rsaEncryptionKeySpecs];

/**
 * Every key usage a spec of that name can be created with.
 */
export function simKmsKeyUsagesFor(name: string): readonly SimKmsKeyUsage[] {
  return everyKeySpec
    .filter((keySpec) => keySpec.name === name)
    .map(({ keyUsage }) => keyUsage);
}

/**
 * Find the key spec with a name and a key usage, or `undefined` where a key of
 * that name cannot be used that way.
 */
export function simKmsKeySpecFor(
  name: string,
  keyUsage: string,
): SimKmsKeySpec | undefined {
  return everyKeySpec.find(
    (keySpec) => keySpec.name === name && keySpec.keyUsage === keyUsage,
  );
}

/**
 * The names of the key specs this simulation models, for a refusal to list.
 */
export function simKmsKeySpecNames(): readonly string[] {
  return simKmsKeySpecs.keys().toArray();
}
