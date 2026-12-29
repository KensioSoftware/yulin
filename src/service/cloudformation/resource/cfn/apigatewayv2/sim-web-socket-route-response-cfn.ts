import type { SimWebSocketRouteResponse } from "../../../../apigatewayv2/websocket/route/response/sim-web-socket-route-response.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

/**
 * CloudFormation-facing values for a simulated WebSocket API route response.
 */
export class SimWebSocketRouteResponseCfn implements SimCfnResourceValueAdapter {
  readonly #response: SimWebSocketRouteResponse;

  constructor(properties: { readonly response: SimWebSocketRouteResponse }) {
    this.#response = properties.response;
  }

  /**
   * AWS::ApiGatewayV2::RouteResponse Ref returns the route response id.
   */
  refValue(): SimCfnTemplateValue {
    return this.#response.routeResponseId;
  }

  /**
   * AWS::ApiGatewayV2::RouteResponse publishes RouteResponseId.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    if (attributeName === "RouteResponseId") {
      return this.#response.routeResponseId;
    }

    throw new Error(
      `Unsupported AWS::ApiGatewayV2::RouteResponse attribute ${attributeName}`,
    );
  }
}
