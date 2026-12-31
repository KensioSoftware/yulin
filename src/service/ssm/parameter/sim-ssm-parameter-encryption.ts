import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimSsmValidationException } from "../error/sim-ssm.error.js";
import type { SimSsmParameter } from "./sim-ssm-parameter.js";
import {
  ssmDefaultKeyAlias,
  type SimSsmKmsCrypto,
} from "./sim-ssm-kms-crypto.js";
import { SimSsmParameterKms } from "./sim-ssm-parameter-kms.js";
import type { SimSsmParameterType } from "./sim-ssm-parameter-type.js";
import { SimSsmParameterValue } from "./sim-ssm-parameter-value.js";
import type { SimSsmParameterVersion } from "./sim-ssm-parameter-version.js";
import type { SimSsmParameterTierName } from "./tier/sim-ssm-parameter-tier.js";

interface SimSsmParameterEncryptionProperties {
  readonly kms: SimSsmKmsCrypto;
}

/**
 * What a SecureString value is stored as, and which key protects it.
 *
 * Parameter Store reports the key the way the write named it.
 */
export interface SimSsmEncryptedValue {
  readonly value: SimSsmParameterValue;
  readonly keyId: string | undefined;
}

/**
 * A submitted value, and the parameter and key it is stored under.
 */
export interface SimSsmValueToStore {
  readonly type: SimSsmParameterType;
  readonly tier: SimSsmParameterTierName;
  readonly parameterArn: string;
  readonly submitted: SimSsmParameterValue;
  readonly keyId: string | undefined;
  readonly caller: SimAwsCaller | undefined;
}

/**
 * Decides when a parameter value is encrypted and when it is decrypted.
 *
 * These rules are worth keeping apart from the KMS calls themselves, because
 * they are what a caller actually trips over: a value stored in the clear
 * because the type said so, and a read that gets a ciphertext back because it
 * did not ask for decryption.
 */
export class SimSsmParameterEncryption {
  private readonly kms: SimSsmParameterKms;

  constructor(properties: SimSsmParameterEncryptionProperties) {
    this.kms = new SimSsmParameterKms(properties);
  }

  /**
   * The stored form of a submitted value, encrypted if the type calls for it.
   */
  async stored(request: SimSsmValueToStore): Promise<SimSsmEncryptedValue> {
    const { type, submitted } = request;

    if (!type.isSecure) {
      this.refuseKeyIdWithoutSecureString(type, request.keyId);

      return { value: submitted, keyId: undefined };
    }

    const keyId = request.keyId ?? ssmDefaultKeyAlias;
    const encrypted = await this.kms.encrypt(
      request.tier,
      request.parameterArn,
      submitted.value,
      keyId,
      request.caller,
    );

    return { value: SimSsmParameterValue.encrypted(encrypted), keyId };
  }

  /**
   * The value a read reports, decrypted only when it was asked for.
   *
   * `WithDecryption` on a parameter that is not encrypted is ignored rather
   * than refused, as real Parameter Store ignores it.
   */
  async reported(
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
    withDecryption: boolean | undefined,
    caller: SimAwsCaller | undefined,
  ): Promise<string> {
    if (withDecryption !== true || !parameter.type.isSecure) {
      return version.value.value;
    }

    return await this.kms.decrypt(
      version.tier,
      parameter.arn.value,
      version.value.value,
      caller,
    );
  }

  private refuseKeyIdWithoutSecureString(
    type: SimSsmParameterType,
    keyId: string | undefined,
  ): void {
    if (keyId === undefined) {
      return;
    }

    throw new SimSsmValidationException(
      `KeyId applies to a SecureString parameter, and this one is a ` +
        `${type.value} parameter. A value stored in the clear is not ` +
        `encrypted with anything.`,
    );
  }
}
