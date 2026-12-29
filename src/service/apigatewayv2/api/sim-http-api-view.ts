import type { SimHttpApiCors } from "./cors/sim-http-api-cors.js";
import type { SimHttpApiCorsConfigurationView } from "./cors/sim-http-api-cors.type.js";

/**
 * The two protocols an API Gateway v2 API can have.
 */
export type SimHttpApiProtocolType = "HTTP" | "WEBSOCKET";

/**
 * Minimal structural API view, as the Create and Get commands return.
 */
export interface SimHttpApiView {
  ApiId: string;
  ApiEndpoint: string;
  Name: string;
  ProtocolType: SimHttpApiProtocolType;
  CreatedDate: Date;
  DisableExecuteApiEndpoint: boolean;
  Description?: string;
  /** How a WebSocket API picks the route of a message. */
  RouteSelectionExpression?: string;
  CorsConfiguration?: SimHttpApiCorsConfigurationView;
}

/**
 * What the view is built from, which one simulated API satisfies.
 */
interface SimHttpApiViewParts {
  readonly apiId: string;
  readonly apiEndpoint: string;
  readonly name: string;
  readonly protocolType: SimHttpApiProtocolType;
  readonly createdDate: Date;
  readonly disableExecuteApiEndpoint: boolean;
  readonly description?: string | undefined;
  readonly routeSelectionExpression?: string | undefined;
  readonly cors?: SimHttpApiCors | undefined;
}

/**
 * Build the AWS-like view of one API.
 *
 * A description is left out rather than reported as empty, in the same way
 * real API Gateway leaves out the field for an API created without one. The
 * creation time is copied, since a Date is mutable and a caller holding the
 * stored one could change when the API says it was created.
 */
export function simHttpApiView(parts: SimHttpApiViewParts): SimHttpApiView {
  const view: SimHttpApiView = {
    ApiId: parts.apiId,
    ApiEndpoint: parts.apiEndpoint,
    Name: parts.name,
    ProtocolType: parts.protocolType,
    CreatedDate: new Date(parts.createdDate),
    DisableExecuteApiEndpoint: parts.disableExecuteApiEndpoint,
    ...(parts.description !== undefined && {
      Description: parts.description,
    }),
    ...(parts.routeSelectionExpression !== undefined && {
      RouteSelectionExpression: parts.routeSelectionExpression,
    }),
    ...(parts.cors !== undefined && {
      CorsConfiguration: parts.cors.view(),
    }),
  };

  return view;
}
