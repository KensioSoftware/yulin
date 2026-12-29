import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApiIntegration } from "../../api/integration/sim-http-api-integration.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import { simCfnFindApi, simCfnWebSocketApi } from "../sim-cfn-api-lookup.js";
import type { SimCfnHttpApiImports } from "../sim-cfn-http-api-imports.js";
import { SimCfnHttpApiIntegrationProperties } from "./sim-cfn-http-api-integration-properties.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnHttpApiIntegrationCreatorProperties {
  readonly apiGatewayV2: SimApiGatewayV2;
  readonly imports: SimCfnHttpApiImports;
}

/**
 * Creates simulated integrations from AWS::ApiGatewayV2::Integration Resources.
 *
 * The integration goes through the ordinary CreateIntegration command, so an
 * unsimulated integration type, payload format or integration URI is refused
 * here with the reason the command gives.
 */
export class SimCfnHttpApiIntegrationCreator {
  private readonly apiGatewayV2: SimApiGatewayV2;
  private readonly imports: SimCfnHttpApiImports;

  constructor(properties: SimCfnHttpApiIntegrationCreatorProperties) {
    this.apiGatewayV2 = properties.apiGatewayV2;
    this.imports = properties.imports;
  }

  /**
   * Create an integration from an AWS::ApiGatewayV2::Integration Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApiIntegration> {
    const integrationProperties = new SimCfnHttpApiIntegrationProperties({
      resource,
      properties,
      webSocket:
        simCfnWebSocketApi(this.apiGatewayV2, properties) !== undefined,
    });
    const apiId = integrationProperties.apiId();
    this.imports.requireNotImported(
      "AWS::ApiGatewayV2::Integration",
      resource,
      apiId,
    );

    const created = await this.apiGatewayV2.createIntegration(
      { input: integrationProperties.createIntegrationInput() },
      options,
    );

    const integration = simCfnFindApi(
      this.apiGatewayV2,
      apiId,
    )?.integrations.find(created.IntegrationId);
    assertDefined(
      integration,
      `sim API Gateway v2 integration ${created.IntegrationId} after ` +
        `CloudFormation creation`,
    );

    return integration;
  }
}
