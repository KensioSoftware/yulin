import type { SimIamResourcePolicyInput } from "../../../iam/authorize/context/sim-iam-auth-z-input.js";
import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import { simSecretsManagerConditions } from "./sim-secrets-manager-conditions.js";
import type { SimSecretsManagerResourcePolicy } from "../../secret/sim-secrets-manager-resource-policy.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";

/**
 * The condition values every request on an existing secret carries.
 */
export function simSecretsManagerSecretConditions(
  secret: SimSecretsManagerSecret,
): SimIamConditions {
  return simSecretsManagerConditions({
    "secretsmanager:SecretId": secret.arn.value,
    "secretsmanager:resource/AllowRotationLambdaArn":
      secret.rotation?.functionArn,
  });
}

/**
 * The resource policies simulated IAM evaluates for a request on a secret,
 * given the policy attached to it.
 */
export function simSecretsManagerResourcePolicies(
  secret: SimSecretsManagerSecret,
  policy: SimSecretsManagerResourcePolicy | undefined = secret.resourcePolicy,
): readonly SimIamResourcePolicyInput[] {
  if (policy === undefined) {
    return [];
  }

  return [
    {
      document: policy.document,
      policyName: "ResourcePolicy",
      resourceArn: secret.arn.value,
    },
  ];
}
