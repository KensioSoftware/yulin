import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimSecretsManagerGeneratedSecretString } from "../../secret/generate/sim-secrets-manager-generated-secret-string.js";

interface SimCfnSecretsManagerSecretValueProperties {
  readonly resource: SimCfnResource;
  readonly supplied: string | undefined;
  readonly generated: SimSecretsManagerGeneratedSecretString | undefined;
}

/**
 * The value a secret's first version holds.
 *
 * A template supplies a value or asks for one to be generated, and cannot do
 * both. A template that does neither creates a secret with no value.
 */
export function simCfnSecretsManagerSecretValue(
  properties: SimCfnSecretsManagerSecretValueProperties,
): string | undefined {
  const { resource, supplied, generated } = properties;

  if (supplied !== undefined && generated !== undefined) {
    throw new Error(
      `Invalid AWS::SecretsManager::Secret Resource ` +
        `${resource.logicalId}: ` +
        "SecretString and GenerateSecretString cannot both be declared: " +
        "a secret either holds the value the template supplies or one " +
        "Secrets Manager generates",
    );
  }

  return supplied ?? generated?.generate();
}
