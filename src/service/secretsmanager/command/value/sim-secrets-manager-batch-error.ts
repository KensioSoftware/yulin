import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { SimKmsAccessDeniedException } from "../../../kms/error/sim-kms.error.js";
import { SimSecretsManagerError } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerBatchError } from "./value.command.js";

/**
 * How BatchGetSecretValue reports a secret it could not read.
 *
 * A caller denied the secret's KMS key is denied that secret alone.
 */
export function simSecretsManagerBatchError(
  secretId: string,
  error: unknown,
): SimSecretsManagerBatchError {
  if (error instanceof SimIamAccessDenied) {
    return {
      SecretId: secretId,
      ErrorCode: "AccessDeniedException",
      Message: error.message,
    };
  }

  if (
    error instanceof SimSecretsManagerError ||
    error instanceof SimKmsAccessDeniedException
  ) {
    return {
      SecretId: secretId,
      ErrorCode: error.name,
      Message: error.message,
    };
  }

  /* v8 ignore next -- reading a secret raises nothing else */
  throw error;
}
