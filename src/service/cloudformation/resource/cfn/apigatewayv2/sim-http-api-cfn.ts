import type { SimApiGatewayV2Api } from "../../../../apigatewayv2/api/sim-api-gateway-v2-api.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimHttpApiCfnProperties {
  readonly api: SimApiGatewayV2Api;
}

/**
 * CloudFormation-facing values for a simulated HTTP or WebSocket API.
 */
export class SimHttpApiCfn implements SimCfnResourceValueAdapter {
  private readonly api: SimApiGatewayV2Api;

  constructor(properties: SimHttpApiCfnProperties) {
    this.api = properties.api;
  }

  /**
   * AWS::ApiGatewayV2::Api Ref returns the API id, which is what every route,
   * integration and stage under the API names it by.
   */
  refValue(): SimCfnTemplateValue {
    return this.api.apiId;
  }

  /**
   * AWS::ApiGatewayV2::Api publishes ApiEndpoint, ApiId and ExecuteApiArn.
   *
   * `ApiEndpoint` is the generated endpoint with no trailing slash and no
   * stage segment, as real API Gateway reports it. That is the real AWS
   * hostname rather than the localhost one, in the same way a Lambda Function
   * URL reports its real hostname; the serving layer accepts both. It is a
   * `wss://` URL for a WebSocket API.
   *
   * AWS documents `ExecuteApiArn` as an ARN and gives no example. The value here
   * is the part of the documented `execute-api` ARNs that names the API.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    if (attributeName === "ApiEndpoint") {
      return this.api.apiEndpoint;
    }

    if (attributeName === "ApiId") {
      return this.api.apiId;
    }

    if (attributeName === "ExecuteApiArn") {
      const { accountId, regionName } = this.api.accountRegionScope;

      return `arn:aws:execute-api:${regionName}:${accountId}:${this.api.apiId}`;
    }

    throw new Error(
      `Unsupported AWS::ApiGatewayV2::Api attribute ${attributeName}`,
    );
  }
}
