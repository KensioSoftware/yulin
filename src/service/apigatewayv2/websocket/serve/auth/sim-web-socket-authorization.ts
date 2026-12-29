import type { SimAwsServiceRequest } from "../../../../../serve/controller/sim-service-controller.js";
import { SimHttpApiExecuteApiArn } from "../../../api/sim-http-api-execute-api-arn.js";
import type {
  SimWebSocketAdmission,
  SimWebSocketConnection,
} from "../../connection/sim-web-socket-connection.js";
import type { SimWebSocketRoute } from "../../route/sim-web-socket-route.js";
import type { SimWebSocketConnectEvent } from "../sim-web-socket-event.type.js";

/**
 * A client asking for a `$connect` route.
 */
export interface SimWebSocketAuthorizationRequest {
  readonly connection: SimWebSocketConnection;
  readonly route: SimWebSocketRoute;
  readonly serviceRequest: SimAwsServiceRequest;
  /** The event the route's own function gets once the client is admitted. */
  readonly event: SimWebSocketConnectEvent;
}

/**
 * The `execute-api` ARN of the `$connect` route a client asks for, which ends
 * in `/<stage>/$connect`.
 */
export function simWebSocketRouteArn({
  connection: { api, stage },
  route: { routeKey },
}: SimWebSocketAuthorizationRequest): string {
  return new SimHttpApiExecuteApiArn({
    api,
    stageName: stage.stageName,
    methodAndPath: routeKey,
  }).toString();
}

export interface SimWebSocketAuthorizationRefusal {
  readonly kind: "refused";
  readonly statusCode: number;
  readonly message: string;
}

/**
 * What a `$connect` route's authorization made of a client.
 */
export type SimWebSocketAuthorization =
  | SimWebSocketAuthorizationRefusal
  | { readonly kind: "admitted"; readonly admission: SimWebSocketAdmission };

/**
 * Refuse a client with a status and the message its response carries.
 */
export function simWebSocketAuthorizationRefusal(
  statusCode: number,
  message: string,
): SimWebSocketAuthorizationRefusal {
  return { kind: "refused", statusCode, message };
}
