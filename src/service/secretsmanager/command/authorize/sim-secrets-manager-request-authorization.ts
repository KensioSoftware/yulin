import type { SimIamAuthorizationInput } from "../../../iam/authorize/context/sim-iam-auth-z-input.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";

/**
 * Ask simulated IAM about one request, and refuse it when it is denied.
 */
export function authorizeSecretsManagerRequest(
  iam: SimIamInterServiceAuthZ,
  input: SimIamAuthorizationInput,
): void {
  const { action, resource } = input;
  const decision = iam.authorize(input);

  if (decision.isDenied) {
    throw new SimIamAccessDenied({
      principal: decision.caller.principal,
      reason: decision.denialReason,
      action,
      resource,
    });
  }
}
