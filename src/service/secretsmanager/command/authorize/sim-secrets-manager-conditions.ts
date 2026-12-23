import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimIamConditionValue } from "../../../iam/policy/sim-iam-policy.js";

const keyArnPrefix = "arn:";

/**
 * Condition values with the ones a request did not supply left out.
 *
 * A key with no value is absent from the request context. A Null condition
 * and an `IfExists` operator both tell the difference.
 */
export function simSecretsManagerConditions(
  values: Readonly<Record<string, SimIamConditionValue | undefined>>,
): SimIamConditions {
  return Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, SimIamConditionValue] =>
        entry[1] !== undefined,
    ),
  );
}

/**
 * The metadata a CreateSecret or UpdateSecret request sets, as condition
 * values.
 *
 * The key ARN is supplied where the request names the key by ARN.
 */
export function simSecretsManagerMetadataConditions(input: {
  readonly Description?: string | undefined;
  readonly KmsKeyId?: string | undefined;
}): SimIamConditions {
  const { Description: description, KmsKeyId: keyId } = input;

  return simSecretsManagerConditions({
    "secretsmanager:Description": description,
    "secretsmanager:KmsKeyId": keyId,
    "secretsmanager:KmsKeyArn":
      keyId?.startsWith(keyArnPrefix) === true ? keyId : undefined,
  });
}
