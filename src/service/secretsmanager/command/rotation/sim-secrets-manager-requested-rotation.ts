import { SimSecretsManagerInvalidRequestException } from "../../error/sim-secrets-manager.error.js";
import { SimSecretsManagerRotation } from "../../rotation/sim-secrets-manager-rotation.js";
import { SimSecretsManagerRotationRules } from "../../rotation/sim-secrets-manager-rotation-rules.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimRotateSecretCommandInput } from "./rotation.command.js";

/**
 * The rotation a request asks for, with whatever it leaves out taken from the
 * secret's existing configuration.
 */
export function simSecretsManagerRequestedRotation(
  secret: SimSecretsManagerSecret,
  input: SimRotateSecretCommandInput,
): SimSecretsManagerRotation {
  const { rotation } = secret;
  const functionArn = input.RotationLambdaARN ?? rotation?.functionArn;

  if (functionArn === undefined) {
    throw new SimSecretsManagerInvalidRequestException(
      "No Lambda rotation function ARN is associated with this secret.",
    );
  }

  return new SimSecretsManagerRotation({
    functionArn,
    rules:
      input.RotationRules === undefined
        ? rotation?.rules
        : new SimSecretsManagerRotationRules(input.RotationRules),
    lastRotatedDate: rotation?.lastRotatedDate,
  });
}
