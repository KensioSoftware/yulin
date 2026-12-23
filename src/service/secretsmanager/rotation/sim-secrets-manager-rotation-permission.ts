import {
  SimSecretsManagerAccessDeniedException,
  SimSecretsManagerRotationFunctionMissing,
} from "../error/sim-secrets-manager.error.js";
import type {
  SimSecretsManagerRotationFunctionRequest,
  SimSecretsManagerRotationFunctions,
} from "./sim-secrets-manager-rotation-functions.js";

/**
 * Refuse a function Secrets Manager cannot invoke for a secret.
 */
export function requireSecretsManagerCanInvoke(
  functions: SimSecretsManagerRotationFunctions,
  request: SimSecretsManagerRotationFunctionRequest,
): void {
  const { functionArn } = request;

  if (!functions.has(functionArn)) {
    throw new SimSecretsManagerRotationFunctionMissing(
      `Secrets Manager cannot invoke the specified Lambda function: ` +
        `${functionArn} is not a simulated Lambda function`,
    );
  }

  if (!functions.allows(request)) {
    throw new SimSecretsManagerAccessDeniedException(
      `Secrets Manager cannot invoke the specified Lambda function. ` +
        `Ensure that the function policy of ${functionArn} grants access ` +
        `to the principal secretsmanager.amazonaws.com.`,
    );
  }
}
