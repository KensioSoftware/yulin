import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimSecretsManagerResourceNotFoundException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";
import { SimCfnSecretsManagerPropertyParser } from "../sim-cfn-secrets-manager-property-parser.js";

const propertyParser = new SimCfnSecretsManagerPropertyParser();

/**
 * The secret a Resource names in its SecretId property.
 */
export function simCfnSecretsManagerAttachedSecret(
  secretsManager: SimSecretsManager,
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): SimSecretsManagerSecret {
  const secretId = propertyParser.requiredString(
    resource,
    properties["SecretId"],
    "SecretId",
  );
  const secret = secretsManager.findSecret(secretId);

  if (!secret) {
    throw new SimSecretsManagerResourceNotFoundException(
      `Secrets Manager can't find the specified secret ${secretId}`,
    );
  }

  return secret;
}

/**
 * The secret a deployed Resource was set on, where the secret can still be
 * changed.
 *
 * A secret that has been deleted outside the Stack leaves nothing to undo.
 */
export function simCfnSecretsManagerChangeableSecret(
  secretsManager: SimSecretsManager,
  resource: SimCfnResource,
): SimSecretsManagerSecret | undefined {
  const secret = resource.simResource as SimSecretsManagerSecret | undefined;

  if (
    secret === undefined ||
    secret.isScheduledForDeletion ||
    secretsManager.findSecret(secret.arn.value) !== secret
  ) {
    return undefined;
  }

  return secret;
}
