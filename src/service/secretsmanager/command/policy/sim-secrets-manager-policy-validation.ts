import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimSecretsManagerMalformedPolicyDocumentException } from "../../error/sim-secrets-manager.error.js";
import { SimSecretsManagerResourcePolicy } from "../../secret/sim-secrets-manager-resource-policy.js";
import type { SimSecretsManagerSecretAccess } from "../sim-secrets-manager-requested-secret.js";
import type { SimSecretsManagerPolicyValidationError } from "./policy.command.js";

/**
 * What ValidateResourcePolicy finds wrong with a policy.
 */
export function simSecretsManagerPolicyValidationErrors(
  value: string | undefined,
): readonly SimSecretsManagerPolicyValidationError[] {
  try {
    if (!new SimSecretsManagerResourcePolicy(value).isPublic) {
      return [];
    }

    return [
      {
        CheckName: "PublicPolicy",
        ErrorMessage: "The resource policy grants broad access to the secret",
      },
    ];
  } catch (error) {
    if (error instanceof SimSecretsManagerMalformedPolicyDocumentException) {
      return [{ CheckName: "PolicySyntax", ErrorMessage: error.message }];
    }

    throw error;
  }
}

/**
 * Ensure the caller may validate a policy.
 *
 * Real Secrets Manager asks for permission to attach a policy as well.
 */
export function authorizeSecretsManagerPolicyValidation(
  { secrets, authorizer }: SimSecretsManagerSecretAccess,
  secretId: string | undefined,
  caller: SimAwsCaller | undefined,
): void {
  for (const action of [
    "secretsmanager:ValidateResourcePolicy",
    "secretsmanager:PutResourcePolicy",
  ]) {
    if (secretId === undefined) {
      authorizer.authorizeAny(action, caller);
    } else {
      authorizer.authorizeSecret(action, secrets.require(secretId), caller);
    }
  }
}
