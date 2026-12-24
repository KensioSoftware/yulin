import { jsonStringify } from "../../../../util/type-guard/json.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";
import { SimCfnSecretsManagerPropertyParser } from "../sim-cfn-secrets-manager-property-parser.js";
import type { SimCfnSecretsManagerResourceType } from "../sim-cfn-secrets-manager-resource-type.js";
import {
  simCfnSecretsManagerAttachedSecret,
  simCfnSecretsManagerChangeableSecret,
} from "./sim-cfn-secrets-manager-attached-secret.js";

/**
 * Deploys AWS::SecretsManager::ResourcePolicy Resources.
 *
 * The policy is attached with the ordinary PutResourcePolicy command. CDK
 * writes this Resource for `addToResourcePolicy` and for a grant to another
 * Account.
 */
export class SimCfnSecretsManagerResourcePolicy implements SimCfnSecretsManagerResourceType {
  private readonly secretsManager: SimSecretsManager;
  private readonly propertyParser = new SimCfnSecretsManagerPropertyParser();

  constructor(secretsManager: SimSecretsManager) {
    this.secretsManager = secretsManager;
  }

  /**
   * Attach the policy to the secret the Resource names.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimSecretsManagerSecret> {
    const secret = simCfnSecretsManagerAttachedSecret(
      this.secretsManager,
      resource,
      properties,
    );
    const policy = this.propertyParser.requiredRecord(
      resource,
      properties["ResourcePolicy"],
      "ResourcePolicy",
    );

    await this.secretsManager.putResourcePolicy(
      {
        input: {
          SecretId: secret.arn.value,
          ResourcePolicy: jsonStringify(policy),
          BlockPublicPolicy: this.propertyParser.optionalBoolean(
            resource,
            properties["BlockPublicPolicy"],
            "BlockPublicPolicy",
          ),
        },
      },
      options,
    );

    return secret;
  }

  /**
   * Take the policy off the secret.
   */
  async delete(
    resource: SimCfnResource,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const secret = simCfnSecretsManagerChangeableSecret(
      this.secretsManager,
      resource,
    );

    if (secret) {
      await this.secretsManager.deleteResourcePolicy(
        { input: { SecretId: secret.arn.value } },
        options,
      );
    }
  }
}
