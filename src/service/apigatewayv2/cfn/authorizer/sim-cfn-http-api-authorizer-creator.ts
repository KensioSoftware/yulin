import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApiAuthorizer } from "../../api/authorizer/sim-http-api-authorizer.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import { simCfnFindApi, simCfnWebSocketApi } from "../sim-cfn-api-lookup.js";
import type { SimCfnHttpApiImports } from "../sim-cfn-http-api-imports.js";
import { SimCfnHttpApiAuthorizerProperties } from "./sim-cfn-http-api-authorizer-properties.js";
import { withoutSimCfnHttpApiAuthorizerOptions } from "./sim-cfn-web-socket-authorizer-options.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnHttpApiAuthorizerCreatorProperties {
  readonly apiGatewayV2: SimApiGatewayV2;
  readonly imports: SimCfnHttpApiImports;
}

/**
 * Creates simulated authorizers from AWS::ApiGatewayV2::Authorizer Resources.
 *
 * The authorizer goes through the ordinary CreateAuthorizer command, so a
 * missing issuer or audience, an identity source that is not a header or query
 * string, and a `REQUEST` authorizer stating no payload format are all
 * refused here with the reason the command gives.
 */
export class SimCfnHttpApiAuthorizerCreator {
  private readonly apiGatewayV2: SimApiGatewayV2;
  private readonly imports: SimCfnHttpApiImports;

  constructor(properties: SimCfnHttpApiAuthorizerCreatorProperties) {
    this.apiGatewayV2 = properties.apiGatewayV2;
    this.imports = properties.imports;
  }

  /**
   * Create an authorizer from an AWS::ApiGatewayV2::Authorizer Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApiAuthorizer> {
    const authorizerProperties = new SimCfnHttpApiAuthorizerProperties({
      resource,
      properties:
        simCfnWebSocketApi(this.apiGatewayV2, properties) === undefined
          ? properties
          : withoutSimCfnHttpApiAuthorizerOptions(resource, properties),
    });
    const apiId = authorizerProperties.apiId();
    this.imports.requireNotImported(
      "AWS::ApiGatewayV2::Authorizer",
      resource,
      apiId,
    );

    const created = await this.apiGatewayV2.createAuthorizer(
      { input: authorizerProperties.createAuthorizerInput() },
      options,
    );

    const authorizer = simCfnFindApi(
      this.apiGatewayV2,
      apiId,
    )?.authorizers.find(created.AuthorizerId);
    assertDefined(
      authorizer,
      `sim API Gateway v2 authorizer ${created.AuthorizerId} after ` +
        `CloudFormation creation`,
    );

    return authorizer;
  }
}
