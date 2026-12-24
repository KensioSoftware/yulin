import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimSecretsManagerMalformedPolicyDocumentException } from "../../error/sim-secrets-manager.error.js";
import { SimSecretsManagerResourcePolicy } from "../../secret/sim-secrets-manager-resource-policy.js";
import type { SimSecretsManagerSecretAccess } from "../sim-secrets-manager-requested-secret.js";
import type {
  SimSecretsManagerPolicyValidationError,
  SimValidateSecretPolicyCommand,
} from "./policy.command.js";

type PolicyValidationInput = SimValidateSecretPolicyCommand["input"];

/**
 * What ValidateResourcePolicy finds wrong with a policy.
 *
 * A request naming a secret has the policy checked against its caller, who
 * has to be able to replace the policy once it is attached.
 */
export function simSecretsManagerPolicyValidationErrors(
  { secrets, authorizer }: SimSecretsManagerSecretAccess,
  { SecretId: secretId, ResourcePolicy: value }: PolicyValidationInput,
  caller: SimAwsCaller | undefined,
): readonly SimSecretsManagerPolicyValidationError[] {
  try {
    const policy = new SimSecretsManagerResourcePolicy(value);
    const errors: SimSecretsManagerPolicyValidationError[] = [];

    if (policy.isPublic) {
      errors.push({
        CheckName: "PublicPolicy",
        ErrorMessage: "The resource policy grants broad access to the secret",
      });
    }

    if (
      secretId !== undefined &&
      !authorizer.keepsPolicyAccess(secrets.require(secretId), policy, caller)
    ) {
      errors.push({
        CheckName: "CallerLockout",
        ErrorMessage:
          "The resource policy would stop the caller from changing it",
      });
    }

    return errors;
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
