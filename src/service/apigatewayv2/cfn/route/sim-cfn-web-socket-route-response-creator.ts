import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import type { SimWebSocketRouteResponse } from "../../websocket/route/response/sim-web-socket-route-response.js";
import { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";
import { simCfnWebSocketApi } from "../sim-cfn-api-lookup.js";

/**
 * Creates simulated route responses from AWS::ApiGatewayV2::RouteResponse
 * Resources, through the ordinary CreateRouteResponse command.
 */
export class SimCfnWebSocketRouteResponseCreator {
  readonly #apiGatewayV2: SimApiGatewayV2;
  readonly #parser = new SimCfnApiGatewayV2PropertyParser({
    resourceType: "AWS::ApiGatewayV2::RouteResponse",
    simulated: ["ApiId", "RouteId", "RouteResponseKey"],
  });

  constructor(properties: { readonly apiGatewayV2: SimApiGatewayV2 }) {
    this.#apiGatewayV2 = properties.apiGatewayV2;
  }

  /**
   * Create a route response from an AWS::ApiGatewayV2::RouteResponse Resource.
   *
   * `ResponseModels` and `ResponseParameters` are recorded, and the route
   * response is created without them.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimWebSocketRouteResponse> {
    this.#parser.ignoreUnsimulated(resource, properties);
    const required = (name: string): string =>
      this.#parser.requiredString(
        resource,
        new Map(Object.entries(properties)).get(name),
        name,
      );
    const routeId = required("RouteId");

    await this.#apiGatewayV2.createRouteResponse(
      {
        input: {
          ApiId: required("ApiId"),
          RouteId: routeId,
          RouteResponseKey: required("RouteResponseKey"),
        },
      },
      options,
    );

    const response = simCfnWebSocketApi(
      this.#apiGatewayV2,
      properties,
    )?.routes.find(routeId)?.response;
    assertDefined(
      response,
      `sim API Gateway v2 route response on route ${routeId} after ` +
        `CloudFormation creation`,
    );

    return response;
  }
}
