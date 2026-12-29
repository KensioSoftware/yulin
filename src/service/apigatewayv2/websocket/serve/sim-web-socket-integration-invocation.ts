import { SimHttpApiExecuteApiArn } from "../../api/sim-http-api-execute-api-arn.js";
import { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import { SimHttpApiInvokeAuthorizer } from "../../serve/auth/sim-http-api-invoke-authorizer.js";
import type { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import type { SimWebSocketRoute } from "../route/sim-web-socket-route.js";
import type { SimWebSocketEvent } from "./sim-web-socket-event.type.js";

/**
 * What came of handing an event to a route's function. `uninvokable` is a
 * function that is missing or that the API has no permission to invoke, and
 * `failed` is one that ran and threw.
 */
export type SimWebSocketInvocation =
  | { readonly kind: "answered"; readonly result: unknown }
  | { readonly kind: "failed" }
  | { readonly kind: "uninvokable" };

/**
 * Invokes the Lambda function behind a WebSocket API route.
 *
 * The permission is decided for the route the event matched, under
 * `<api-id>/<stage>/<route-key>`. A grant for `$connect` leaves the other
 * routes closed. CDK writes the source ARN as `<api-id>/*$connect`, and the
 * wildcard covers the stage.
 */
export class SimWebSocketIntegrationInvocation {
  readonly #router: SimApiGatewayV2Router;

  constructor(properties: { readonly router: SimApiGatewayV2Router }) {
    this.#router = properties.router;
  }

  /**
   * Invoke a route's function with an event.
   */
  async invoke(
    connection: SimWebSocketConnection,
    route: SimWebSocketRoute,
    event: SimWebSocketEvent,
  ): Promise<SimWebSocketInvocation> {
    const { api, stage } = connection;
    const lambdaUri = api.integrations.find(route.integrationId)?.target;
    const target =
      lambdaUri instanceof SimHttpApiLambdaUri
        ? this.#router.functionFor(lambdaUri)
        : undefined;

    if (target === undefined) {
      return { kind: "uninvokable" };
    }

    const sourceArn = new SimHttpApiExecuteApiArn({
      api,
      stageName: stage.stageName,
      methodAndPath: route.routeKey,
    });
    const authorizer = new SimHttpApiInvokeAuthorizer({ iam: target.iam });

    if (authorizer.authorize({ api, target, sourceArn }).isDenied) {
      return { kind: "uninvokable" };
    }

    try {
      return {
        kind: "answered",
        result: await target.simFunction.invoke(event, target.resource.arn),
      };
    } catch {
      return { kind: "failed" };
    }
  }
}
