import type { SimCognitoResourceServer } from "../../../../cognito/user-pool/resource-server/sim-cognito-resource-server.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimCognitoResourceServerCfnProperties {
  readonly server: SimCognitoResourceServer;
}

/**
 * CloudFormation-facing values for a simulated Cognito resource server.
 */
export class SimCognitoResourceServerCfn implements SimCfnResourceValueAdapter {
  private readonly server: SimCognitoResourceServer;

  constructor(properties: SimCognitoResourceServerCfnProperties) {
    this.server = properties.server;
  }

  /**
   * AWS::Cognito::UserPoolResourceServer Ref returns the identifier. A CDK app
   * client joins it to a scope name to write its `AllowedOAuthScopes`.
   */
  refValue(): SimCfnTemplateValue {
    return this.server.identifier;
  }

  /**
   * AWS::Cognito::UserPoolResourceServer publishes no Fn::GetAtt attributes.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    throw new Error(
      `Unsupported AWS::Cognito::UserPoolResourceServer attribute ${attributeName}`,
    );
  }
}
