import { assertDefined } from "../../../../util/type-guard/defined.js";
import { SimKmsAlgorithmChoice } from "./sim-kms-algorithm-choice.js";
import type { SimKmsSigningAlgorithm } from "./sim-kms-signing-algorithm.js";

/**
 * What a key can be used for. A key has exactly one usage, fixed when it is
 * created, and it is what decides which operations the key answers.
 */
export const SimKmsKeyUsage = {
  EncryptDecrypt: "ENCRYPT_DECRYPT",
  SignVerify: "SIGN_VERIFY",
  GenerateVerifyMac: "GENERATE_VERIFY_MAC",
} as const;

export type SimKmsKeyUsage =
  (typeof SimKmsKeyUsage)[keyof typeof SimKmsKeyUsage];

/**
 * The Node key pair parameters behind an asymmetric key spec.
 *
 * A key spec is an AWS name for a curve or a modulus length, so this is the
 * translation of that name into what `generateKeyPairSync` needs.
 */
export interface SimKmsEcKeyPair {
  readonly type: "ec";
  readonly namedCurve: string;
}

export interface SimKmsRsaKeyPair {
  readonly type: "rsa";
  readonly modulusLength: number;
}

export type SimKmsKeyPairParameters = SimKmsEcKeyPair | SimKmsRsaKeyPair;

interface SimKmsKeySpecProperties {
  readonly name: string;
  readonly keyUsage: SimKmsKeyUsage;
  readonly keyPair?: SimKmsKeyPairParameters | undefined;
  readonly signingAlgorithms?: readonly SimKmsSigningAlgorithm[] | undefined;
  readonly encryptionAlgorithms?: readonly string[] | undefined;
  readonly macAlgorithms?: readonly string[] | undefined;
}

/**
 * One key spec this simulation models, and what a key of that spec can do.
 *
 * The spec is the single answer to three questions that used to be constants:
 * what material the key holds, which operations it answers, and which
 * algorithms those operations accept.
 *
 * An RSA key can be made to sign or to encrypt, and each of the two is a spec
 * of its own here under the same name.
 */
export class SimKmsKeySpec {
  public readonly name: string;
  public readonly keyUsage: SimKmsKeyUsage;
  public readonly signingAlgorithms: readonly SimKmsSigningAlgorithm[];
  public readonly encryptionAlgorithms: readonly string[];
  public readonly macAlgorithms: readonly string[];

  private readonly keyPair: SimKmsKeyPairParameters | undefined;

  constructor(properties: SimKmsKeySpecProperties) {
    this.name = properties.name;
    this.keyUsage = properties.keyUsage;
    this.keyPair = properties.keyPair;
    this.signingAlgorithms = properties.signingAlgorithms ?? [];
    this.encryptionAlgorithms = properties.encryptionAlgorithms ?? [];
    this.macAlgorithms = properties.macAlgorithms ?? [];
  }

  /**
   * Whether this spec holds a key pair rather than symmetric key material.
   */
  get isAsymmetric(): boolean {
    return this.keyPair !== undefined;
  }

  /**
   * Whether a key of another spec does the same job, which is what lets an
   * alias move between the two.
   */
  isSameKindAs(other: SimKmsKeySpec): boolean {
    return (
      this.keyUsage === other.keyUsage &&
      this.isAsymmetric === other.isAsymmetric
    );
  }

  /**
   * The Node key pair parameters for this spec.
   */
  keyPairParameters(): SimKmsKeyPairParameters {
    const keyPair = this.keyPair;
    assertDefined(keyPair, `key pair parameters for key spec ${this.name}`);

    return keyPair;
  }

  /**
   * The signing algorithm names, as DescribeKey and GetPublicKey report them.
   */
  signingAlgorithmNames(): readonly string[] {
    return this.signingAlgorithms.map((algorithm) => algorithm.name);
  }

  /**
   * Resolve the signing algorithm a Sign or Verify request asks for.
   */
  requireSigningAlgorithm(
    algorithmName: string | undefined,
  ): SimKmsSigningAlgorithm {
    const name = this.choice(
      "SigningAlgorithm",
      "sign or verify",
      this.signingAlgorithmNames(),
    ).require(algorithmName);
    const algorithm = this.signingAlgorithms.find(
      (candidate) => candidate.name === name,
    );
    assertDefined(algorithm, `signing algorithm ${name}`);

    return algorithm;
  }

  /**
   * Resolve the encryption algorithm a request asks for.
   */
  requireEncryptionAlgorithm(algorithmName: string): string {
    return this.choice(
      "EncryptionAlgorithm",
      "encrypt or decrypt",
      this.encryptionAlgorithms,
    ).require(algorithmName);
  }

  /**
   * Resolve the MAC algorithm a GenerateMac or VerifyMac request asks for.
   */
  requireMacAlgorithm(algorithmName: string | undefined): string {
    return this.choice(
      "MacAlgorithm",
      "generate or verify a MAC",
      this.macAlgorithms,
    ).require(algorithmName);
  }

  private choice(
    parameterName: string,
    purpose: string,
    algorithmNames: readonly string[],
  ): SimKmsAlgorithmChoice {
    return new SimKmsAlgorithmChoice({
      keySpecName: this.name,
      keyUsage: this.keyUsage,
      parameterName,
      purpose,
      algorithmNames,
    });
  }
}
