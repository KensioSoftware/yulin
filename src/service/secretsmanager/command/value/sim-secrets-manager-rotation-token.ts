import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";

const rotationTokenPattern = /^[a-zA-Z0-9-]{36,256}$/u;

/**
 * Refuse a RotationToken Secrets Manager could not have issued.
 *
 * A rotation function working through an assumed role sends back the token its
 * event carried. The simulation has nothing to check it against beyond its
 * shape.
 */
export function requireSecretsManagerRotationToken(
  token: string | undefined,
): void {
  if (token !== undefined && !rotationTokenPattern.test(token)) {
    throw new SimSecretsManagerInvalidParameterException(
      "RotationToken must be 36 to 256 letters, digits and hyphens",
    );
  }
}
