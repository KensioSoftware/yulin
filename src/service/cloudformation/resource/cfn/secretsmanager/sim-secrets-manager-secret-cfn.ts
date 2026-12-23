import type { SimSecretsManagerSecret } from "../../../../secretsmanager/secret/sim-secrets-manager-secret.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimSecretsManagerSecretCfnProperties {
  readonly resourceType: string;
  readonly secret: SimSecretsManagerSecret;
}

/**
 * CloudFormation-facing values for a simulated Secrets Manager secret, and for
 * the Resources that set something on one.
 */
export class SimSecretsManagerSecretCfn implements SimCfnResourceValueAdapter {
  private readonly resourceType: string;
  private readonly secret: SimSecretsManagerSecret;

  constructor(properties: SimSecretsManagerSecretCfnProperties) {
    this.resourceType = properties.resourceType;
    this.secret = properties.secret;
  }

  /**
   * Ref returns the full secret ARN for every AWS::SecretsManager::* type. The
   * ARN includes the random suffix, and works as a SecretId.
   */
  refValue(): SimCfnTemplateValue {
    return this.secret.arn.value;
  }

  /**
   * The one attribute each AWS::SecretsManager::* type has.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    switch (attributeName) {
      case "Id": {
        return this.secret.arn.value;
      }
      default: {
        throw new Error(
          `Unsupported ${this.resourceType} attribute ${attributeName}`,
        );
      }
    }
  }
}
