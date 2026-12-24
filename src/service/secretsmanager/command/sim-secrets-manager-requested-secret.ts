import type { SimIamConditions } from "../../iam/tag/sim-iam-tag-conditions.js";
import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretStore } from "../secret/sim-secrets-manager-secret-store.js";
import type { SimSecretsManagerAuthorizer } from "./authorize/sim-secrets-manager-authorizer.js";
import type { SimSecretsManagerCommandOptions } from "./sim-secrets-manager-command-options.js";

/**
 * What a command handler needs to reach the secret a request names.
 */
export interface SimSecretsManagerSecretAccess {
  readonly secrets: SimSecretsManagerSecretStore;
  readonly authorizer: SimSecretsManagerAuthorizer;
}

/**
 * The secret a request names, once the caller is known to be allowed the
 * action on it and the secret is known not to be waiting for deletion.
 */
export function simSecretsManagerRequestedSecret(
  access: SimSecretsManagerSecretAccess,
  action: string,
  secretId: string | undefined,
  options: SimSecretsManagerCommandOptions | undefined,
  conditions?: SimIamConditions,
): SimSecretsManagerSecret {
  const secret = access.secrets.require(secretId);

  access.authorizer.authorizeSecret(
    `secretsmanager:${action}`,
    secret,
    options?.caller,
    conditions,
  );
  secret.requireNotScheduledForDeletion();

  return secret;
}

/**
 * How a response names the secret it is about.
 */
export function simSecretsManagerSecretIdentity(
  secret: SimSecretsManagerSecret,
): { readonly $metadata: object; readonly ARN: string; readonly Name: string } {
  return { $metadata: {}, ARN: secret.arn.value, Name: secret.name };
}
