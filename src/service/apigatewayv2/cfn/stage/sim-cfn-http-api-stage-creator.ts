import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApiStage } from "../../api/stage/sim-http-api-stage.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import { simCfnFindApi, simCfnWebSocketApi } from "../sim-cfn-api-lookup.js";
import { SimCfnHttpApiStageProperties } from "./sim-cfn-http-api-stage-properties.js";
import { withoutSimCfnAccessLogSettings } from "./sim-cfn-web-socket-stage-access-log.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnHttpApiStageCreatorProperties {
  readonly apiGatewayV2: SimApiGatewayV2;
}

/**
 * Creates simulated stages from AWS::ApiGatewayV2::Stage Resources.
 *
 * A stage depends on its API and on nothing else, so CDK's `$default` stage is
 * created before any of the routes it serves. That is the same order real
 * CloudFormation uses, and it works here because a stage holds no copy of the
 * routes: it is matched against whatever the API has when a request arrives.
 */
export class SimCfnHttpApiStageCreator {
  private readonly apiGatewayV2: SimApiGatewayV2;

  constructor(properties: SimCfnHttpApiStageCreatorProperties) {
    this.apiGatewayV2 = properties.apiGatewayV2;
  }

  /**
   * Create a stage from an AWS::ApiGatewayV2::Stage Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApiStage> {
    const stageProperties = new SimCfnHttpApiStageProperties({
      resource,
      properties:
        simCfnWebSocketApi(this.apiGatewayV2, properties) === undefined
          ? properties
          : withoutSimCfnAccessLogSettings(resource, properties),
    });
    const apiId = stageProperties.apiId();

    const created = await this.apiGatewayV2.createStage(
      { input: stageProperties.createStageInput() },
      options,
    );

    const stage = simCfnFindApi(this.apiGatewayV2, apiId)?.stages.find(
      created.StageName,
    );
    assertDefined(
      stage,
      `sim API Gateway v2 stage ${created.StageName} after CloudFormation creation`,
    );

    return stage;
  }
}
