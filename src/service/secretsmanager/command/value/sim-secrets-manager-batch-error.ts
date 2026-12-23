import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { SimSecretsManagerError } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerBatchError } from "./value.command.js";

/**
 * How BatchGetSecretValue reports a secret it could not read.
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

  if (error instanceof SimSecretsManagerError) {
    return {
      SecretId: secretId,
      ErrorCode: error.name,
      Message: error.message,
    };
  }

  /* v8 ignore next -- reading a secret raises nothing else */
  throw error;
}
