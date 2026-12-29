import { simHttpApiMayNotInvokeAuthorizer } from "../../../serve/auth/sim-http-api-invoke-authorizer.js";
import type { SimApiGatewayV2Router } from "../../../serve/sim-api-gateway-v2-router.js";
import { SimWebSocketAuthorizer } from "../../authorizer/sim-web-socket-authorizer.js";
import type { SimWebSocketAuthorizerEvent } from "../sim-web-socket-event.type.js";
import {
  type SimWebSocketAuthorization,
  type SimWebSocketAuthorizationRequest,
  simWebSocketAuthorizationRefusal,
  simWebSocketRouteArn,
} from "./sim-web-socket-authorization.js";
import {
  simWebSocketAuthorizerFailure,
  SimWebSocketAuthorizerResponse,
  simWebSocketUnauthorizedMessage,
} from "./sim-web-socket-authorizer-response.js";

/** The upgrade headers of AWS's sample authorizer event. */
const upgradeHeaders = {
  Connection: "upgrade",
  "content-length": "0",
  Upgrade: "websocket",
};

/**
 * Decides whether a client may have a `CUSTOM` `$connect` route, by invoking
 * the function its authorizer names.
 *
 * A client missing an identity source gets a 401, and the function never runs.
 * An authorizer that cannot answer gets the client a 500. That covers one that
 * was deleted, and a function that is missing, that the API may not invoke or
 * that throws.
 */
export class SimWebSocketLambdaAuthorizer {
  readonly #router: SimApiGatewayV2Router;

  constructor(properties: { readonly router: SimApiGatewayV2Router }) {
    this.#router = properties.router;
  }

  /**
   * Ask the route's authorizer about a client.
   */
  async authorize(
    request: SimWebSocketAuthorizationRequest,
  ): Promise<SimWebSocketAuthorization> {
    const { connection, route, serviceRequest } = request;
    const { api, stage } = connection;
    const authorizer = api.authorizers.find(route.authorizerId ?? "");

    if (!(authorizer instanceof SimWebSocketAuthorizer)) {
      return simWebSocketAuthorizerFailure;
    }

    const { stageVariables } = stage;

    if (
      !authorizer.identifies({
        request: serviceRequest.request,
        stageVariables,
      })
    ) {
      return simWebSocketAuthorizationRefusal(
        401,
        simWebSocketUnauthorizedMessage,
      );
    }

    const target = this.#router.functionFor(authorizer.lambdaUri);

    if (
      target === undefined ||
      simHttpApiMayNotInvokeAuthorizer(api, authorizer, target)
    ) {
      return simWebSocketAuthorizerFailure;
    }

    const event = this.#event(request);
    const response = new SimWebSocketAuthorizerResponse({
      routeArn: event.methodArn,
      sourceIp: serviceRequest.sourceIp,
    });

    try {
      return response.read(
        await target.simFunction.invoke(event, target.resource.arn),
      );
    } catch (error) {
      return response.failed(error);
    }
  }

  /**
   * The event the authorizer's function gets. It is a copy, and nothing the
   * function does to it reaches the `$connect` function.
   */
  #event(
    request: SimWebSocketAuthorizationRequest,
  ): SimWebSocketAuthorizerEvent {
    const { event } = request;
    const {
      headers,
      multiValueHeaders,
      queryStringParameters = {},
      multiValueQueryStringParameters = {},
      stageVariables = {},
      requestContext,
    } = structuredClone(event);

    return {
      type: "REQUEST",
      methodArn: simWebSocketRouteArn(request),
      headers: { ...headers, ...upgradeHeaders },
      multiValueHeaders: {
        ...multiValueHeaders,
        ...Object.fromEntries(
          Object.entries(upgradeHeaders).map(([name, value]) => [
            name,
            [value],
          ]),
        ),
      },
      queryStringParameters,
      multiValueQueryStringParameters,
      stageVariables,
      requestContext,
    };
  }
}
