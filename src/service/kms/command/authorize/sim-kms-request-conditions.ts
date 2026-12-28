import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimKmsEncryptionContext } from "../../key/sim-kms-encryption-context.js";
import type { SimKmsKeySpec } from "../../key/spec/sim-kms-key-spec.js";
import { SimKmsViaService } from "../../key/sim-kms-via-service.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

/**
 * The condition values any request carries.
 *
 * A request the caller made itself supplies no `kms:ViaService`, so a policy
 * conditioned on it fails to match rather than matching anything.
 */
export function simKmsRequestConditions(
  { requestConditions = {}, viaService }: SimKmsRequestOptions,
  regionName: string,
): SimIamConditions {
  return viaService === undefined
    ? requestConditions
    : {
        ...requestConditions,
        ...new SimKmsViaService(viaService, regionName).asConditionContext(),
      };
}

/**
 * The condition values an encryption or decryption supplies to IAM.
 *
 * Each encryption context pair is `kms:EncryptionContext:` followed by its
 * key, and the keys together are `kms:EncryptionContextKeys`. A request with
 * no encryption context supplies neither.
 */
export function simKmsEncryptionConditions(
  encryptionAlgorithm: string,
  encryptionContext: SimKmsEncryptionContext = {},
): SimIamConditions {
  const contextKeys = Object.keys(encryptionContext);

  return {
    "kms:EncryptionAlgorithm": encryptionAlgorithm,
    ...Object.fromEntries(
      Object.entries(encryptionContext).map(([key, value]) => [
        `kms:EncryptionContext:${key}`,
        value,
      ]),
    ),
    ...(contextKeys.length > 0 && {
      "kms:EncryptionContextKeys": contextKeys,
    }),
  };
}

/**
 * The condition values describing the type of a key, for a request creating
 * one and for every request on one that exists.
 */
export function simKmsKeyTypeConditions(
  keySpec: SimKmsKeySpec,
): SimIamConditions {
  return {
    "kms:KeySpec": keySpec.name,
    "kms:KeyUsage": keySpec.keyUsage,
    "kms:KeyOrigin": "AWS_KMS",
    "kms:MultiRegion": false,
  };
}
