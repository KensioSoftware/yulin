import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimWebSocketRouteResponseView } from "../../websocket/route/response/sim-web-socket-route-response.js";

/**
 * Minimal structural sim API Gateway v2 CreateRouteResponse command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/CreateRouteResponseCommand/
 */
export interface SimCreateRouteResponseCommand {
  readonly input: SimCreateRouteResponseCommandInput;
}

export interface SimCreateRouteResponseCommandInput {
  readonly ApiId?: string | undefined;
  readonly RouteId?: string | undefined;
  readonly RouteResponseKey?: string | undefined;
}

export interface SimCreateRouteResponseCommandOutput extends SimWebSocketRouteResponseView {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 GetRouteResponses command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/GetRouteResponsesCommand/
 */
export interface SimGetRouteResponsesCommand {
  readonly input: SimGetRouteResponsesCommandInput;
}

export interface SimGetRouteResponsesCommandInput {
  readonly ApiId?: string | undefined;
  readonly RouteId?: string | undefined;
  readonly MaxResults?: string | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimGetRouteResponsesCommandOutput {
  readonly Items: readonly SimWebSocketRouteResponseView[];
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 DeleteRouteResponse command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/DeleteRouteResponseCommand/
 */
export interface SimDeleteRouteResponseCommand {
  readonly input: SimDeleteRouteResponseCommandInput;
}

export interface SimDeleteRouteResponseCommandInput {
  readonly ApiId?: string | undefined;
  readonly RouteId?: string | undefined;
  readonly RouteResponseId?: string | undefined;
}

export interface SimDeleteRouteResponseCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
