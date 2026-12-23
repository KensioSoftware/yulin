import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";
import type { SimCfnSecretsManagerResourceType } from "../sim-cfn-secrets-manager-resource-type.js";
import { simCfnSecretsManagerIgnoreProperties } from "../sim-cfn-secrets-manager-ignored-properties.js";
import { simCfnSecretsManagerAttachedSecret } from "./sim-cfn-secrets-manager-attached-secret.js";

const ignoredReason =
  "Simulated Secrets Manager does not write a database's connection details " +
  "into the secret";

const ignoredTarget: ReadonlyMap<string, string> = new Map([
  ["TargetId", ignoredReason],
  ["TargetType", ignoredReason],
]);

/**
 * Deploys AWS::SecretsManager::SecretTargetAttachment Resources.
 *
 * Real CloudFormation writes the connection details of a database into the
 * secret. The simulation has no database to read them from, and records the
 * target as ignored. The Resource still has to exist, since a template reaches
 * the secret through its Ref.
 */
export class SimCfnSecretsManagerTargetAttachment implements SimCfnSecretsManagerResourceType {
  private readonly secretsManager: SimSecretsManager;

  constructor(secretsManager: SimSecretsManager) {
    this.secretsManager = secretsManager;
  }

  /**
   * Find the secret the Resource names, and leave its value alone.
   */
  create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
  ): Promise<SimSecretsManagerSecret> {
    const secret = simCfnSecretsManagerAttachedSecret(
      this.secretsManager,
      resource,
      properties,
    );

    simCfnSecretsManagerIgnoreProperties(resource, properties, ignoredTarget);

    return Promise.resolve(secret);
  }

  /**
   * Leave the secret alone, as its creation did.
   */
  delete(): Promise<void> {
    return Promise.resolve();
  }
}
