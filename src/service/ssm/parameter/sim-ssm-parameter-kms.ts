import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimSsmEnvelope } from "./sim-ssm-envelope.js";
import { reportingKeyProblems } from "./sim-ssm-kms-key-problems.js";
import {
  ssmKmsViaService,
  type SimSsmKmsCrypto,
} from "./sim-ssm-kms-crypto.js";
import type { SimSsmParameterTierName } from "./tier/sim-ssm-parameter-tier.js";

/**
 * The encryption context key Parameter Store binds every SecureString value
 * to, holding the ARN of the parameter being encrypted.
 *
 * Binding it means a ciphertext lifted out of one parameter cannot be
 * decrypted as another, and it is what a `kms:EncryptionContext:PARAMETER_ARN`
 * policy condition matches on real AWS.
 */
const parameterArnContextKey = "PARAMETER_ARN";

/**
 * The data key an advanced tier value is encrypted under.
 */
const dataKeySpec = "AES_256";

interface SimSsmParameterKmsProperties {
  readonly kms: SimSsmKmsCrypto;
}

/**
 * The KMS calls a SecureString parameter makes.
 *
 * The calls are made as the caller rather than as the service. Under a
 * customer managed key a standard tier write needs `kms:Encrypt` on the key
 * and a decrypting read needs `kms:Decrypt`, each on top of the SSM permission
 * for the parameter itself.
 *
 * They are also made through the service, and passing through it is what
 * reaches the `aws/ssm` managed key at all. That key's policy allows the
 * cryptographic actions to a wildcard principal under `kms:ViaService` and
 * `kms:CallerAccount` conditions, and Parameter Store supplies the first of
 * them. A grant of that shape delegates nothing to IAM, and it admits the
 * request by itself. A Role holding `ssm:GetParameter` and nothing on KMS
 * reads the decrypted value, as it does in an account. A caller in another
 * Account fails the `kms:CallerAccount` condition, and a caller reaching KMS
 * directly carries no `kms:ViaService` for the policy to match.
 *
 * An advanced tier value goes through envelope encryption. Its write needs
 * `kms:GenerateDataKey` on the key in place of `kms:Encrypt`, and its read
 * needs `kms:Decrypt` as before.
 */
export class SimSsmParameterKms {
  private readonly kms: SimSsmKmsCrypto;

  constructor(properties: SimSsmParameterKmsProperties) {
    this.kms = properties.kms;
  }

  /**
   * Encrypt a parameter value, bound to the ARN of the parameter holding it.
   */
  async encrypt(
    tier: SimSsmParameterTierName,
    parameterArn: string,
    plaintext: string,
    keyId: string,
    caller: SimAwsCaller | undefined,
  ): Promise<string> {
    return tier === "Advanced"
      ? await this.sealed(parameterArn, plaintext, keyId, caller)
      : await this.encrypted(parameterArn, plaintext, keyId, caller);
  }

  /**
   * Decrypt a parameter value, which needs the same binding it was made with.
   */
  async decrypt(
    tier: SimSsmParameterTierName,
    parameterArn: string,
    stored: string,
    caller: SimAwsCaller | undefined,
  ): Promise<string> {
    if (tier === "Advanced") {
      const envelope = SimSsmEnvelope.from(stored);

      return envelope.open(
        await this.decrypted(parameterArn, envelope.dataKeyCiphertext, caller),
      );
    }

    const plaintext = await this.decrypted(
      parameterArn,
      Buffer.from(stored, "base64"),
      caller,
    );

    return Buffer.from(plaintext).toString("utf8");
  }

  private async encrypted(
    parameterArn: string,
    plaintext: string,
    keyId: string,
    caller: SimAwsCaller | undefined,
  ): Promise<string> {
    const encrypted = await reportingKeyProblems(
      async () =>
        await this.kms.encrypt(
          {
            input: {
              KeyId: keyId,
              Plaintext: Buffer.from(plaintext, "utf8"),
              EncryptionContext: this.contextFor(parameterArn),
            },
          },
          { caller, viaService: ssmKmsViaService },
        ),
    );

    assertDefined(
      encrypted.CiphertextBlob,
      `Simulated KMS encrypted ${parameterArn} to nothing`,
    );

    return Buffer.from(encrypted.CiphertextBlob).toString("base64");
  }

  private async sealed(
    parameterArn: string,
    plaintext: string,
    keyId: string,
    caller: SimAwsCaller | undefined,
  ): Promise<string> {
    const dataKey = await reportingKeyProblems(
      async () =>
        await this.kms.generateDataKey(
          {
            input: {
              KeyId: keyId,
              KeySpec: dataKeySpec,
              EncryptionContext: this.contextFor(parameterArn),
            },
          },
          { caller, viaService: ssmKmsViaService },
        ),
    );

    assertDefined(
      dataKey.Plaintext,
      `Simulated KMS generated no data key for ${parameterArn}`,
    );
    assertDefined(
      dataKey.CiphertextBlob,
      `Simulated KMS encrypted no data key for ${parameterArn}`,
    );

    return SimSsmEnvelope.seal(
      plaintext,
      dataKey.Plaintext,
      dataKey.CiphertextBlob,
    ).stored;
  }

  private async decrypted(
    parameterArn: string,
    ciphertext: Uint8Array,
    caller: SimAwsCaller | undefined,
  ): Promise<Uint8Array> {
    const decrypted = await reportingKeyProblems(
      async () =>
        await this.kms.decrypt(
          {
            input: {
              CiphertextBlob: ciphertext,
              EncryptionContext: this.contextFor(parameterArn),
            },
          },
          { caller, viaService: ssmKmsViaService },
        ),
    );

    assertDefined(
      decrypted.Plaintext,
      `Simulated KMS decrypted ${parameterArn} to nothing`,
    );

    return decrypted.Plaintext;
  }

  private contextFor(parameterArn: string): Readonly<Record<string, string>> {
    return { [parameterArnContextKey]: parameterArn };
  }
}
