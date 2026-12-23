import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import type { SimCfnResource } from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCfnResourceCallerOptions } from "../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

/**
 * What deploys and removes one AWS::SecretsManager::* Resource type.
 *
 * Every type stands for a secret, or for something set on one. The simulated
 * object of each is that secret.
 */
export interface SimCfnSecretsManagerResourceType {
  create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimSecretsManagerSecret>;

  delete(
    resource: SimCfnResource,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void>;
}

/**
 * The refusal of a Resource, or of something it asks for, that this simulation
 * does not deploy.
 *
 * The wording is what makes the Stack skip the Resource and carry on.
 */
export function unsupportedSimCfnSecretsManagerResource(
  refused: string,
): Error {
  return new Error(
    `Unsupported sim Secrets Manager CloudFormation Resource ${refused}`,
  );
}

/**
 * What deploys a Resource type, refusing a type with nothing to deploy it.
 */
export function simCfnSecretsManagerResourceTypeNamed(
  resourceTypes: ReadonlyMap<string, SimCfnSecretsManagerResourceType>,
  resourceTypeName: string,
): SimCfnSecretsManagerResourceType {
  const resourceType = resourceTypes.get(resourceTypeName);

  if (resourceType === undefined) {
    throw unsupportedSimCfnSecretsManagerResource(resourceTypeName);
  }

  return resourceType;
}
