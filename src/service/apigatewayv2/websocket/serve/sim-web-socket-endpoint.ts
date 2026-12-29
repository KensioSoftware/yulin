import type { SimAwsServiceRequest } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simHttpApiPathSegments } from "../../api/route/path/sim-http-api-path-segments.js";
import type { SimHttpApiStage } from "../../api/stage/sim-http-api-stage.js";
import { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import type {
  SimWebSocketClient,
  SimWebSocketClose,
} from "../connection/sim-web-socket-client.type.js";
import {
  makeSimWebSocketId,
  SimWebSocketConnection,
} from "../connection/sim-web-socket-connection.js";
import {
  simWebSocketConnectRouteKey,
  simWebSocketDisconnectRouteKey,
  type SimWebSocketRoute,
} from "../route/sim-web-socket-route.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketAdmittedContext } from "./auth/sim-web-socket-admitted-context.js";
import { SimWebSocketConnectAuthorizer } from "./auth/sim-web-socket-connect-authorizer.js";
import {
  simWebSocketAccepted,
  simWebSocketErrorBody,
  type SimWebSocketHandshake,
  simWebSocketRefused,
  simWebSocketUnauthorized,
} from "./sim-web-socket-handshake.js";
import { SimWebSocketEventBuilder } from "./sim-web-socket-event-builder.js";
import { SimWebSocketIntegrationInvocation } from "./sim-web-socket-integration-invocation.js";

interface SimWebSocketUpgrade {
  /** The upgrade request, routed to an API id and attributed to a caller. */
  readonly serviceRequest: SimAwsServiceRequest;
  /** The names of the request's headers as the client wrote them. */
  readonly headerNames: readonly string[];
  readonly client: SimWebSocketClient;
}

/**
 * The endpoint WebSocket clients connect to.
 *
 * It holds nothing about how a client is connected. Whatever carries the
 * connection passes the upgrade request and the client's messages in, and
 * gives a `SimWebSocketClient` to be sent to.
 */
export class SimWebSocketEndpoint {
  readonly #simAws: SimAws;
  readonly #router: SimApiGatewayV2Router;
  readonly #events: SimWebSocketEventBuilder;
  readonly #integration: SimWebSocketIntegrationInvocation;
  readonly #authorizer: SimWebSocketConnectAuthorizer;

  constructor(properties: { readonly simAws: SimAws }) {
    this.#simAws = properties.simAws;
    this.#router = new SimApiGatewayV2Router(properties);
    this.#events = new SimWebSocketEventBuilder({ clock: properties.simAws });
    this.#integration = new SimWebSocketIntegrationInvocation({
      router: this.#router,
    });
    this.#authorizer = new SimWebSocketConnectAuthorizer({
      router: this.#router,
    });
  }

  /**
   * Answer a client asking to connect.
   *
   * The `$connect` route authorizes the client and runs first, and the
   * connection opens only if both succeed. An API with no `$connect` route accepts every client, unless a
   * template declared one that could not be deployed.
   */
  async connect(upgrade: SimWebSocketUpgrade): Promise<SimWebSocketHandshake> {
    const { serviceRequest, client } = upgrade;
    const { request, sourceIp } = serviceRequest;
    const api = this.#router.routeWebSocket(serviceRequest.target);
    const stage = this.#stage(api, new URL(request.url));

    if (api === undefined || stage === undefined) {
      return simWebSocketRefused(403, "Forbidden");
    }

    const route = api.routes.findByKey(simWebSocketConnectRouteKey);

    if (route === undefined && api.clientRefusal !== undefined) {
      return simWebSocketRefused(501, api.clientRefusal);
    }

    if (!stage.admits(simWebSocketConnectRouteKey)) {
      return simWebSocketRefused(429, "Too Many Requests");
    }

    const connection = new SimWebSocketConnection({
      api,
      stage,
      client,
      connectedAt: this.#simAws.now(),
      sourceIp,
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    const handshake =
      route === undefined
        ? ({ kind: "accepted", connection } as const)
        : await this.#connectThrough(route, connection, upgrade);

    if (handshake.kind === "accepted") {
      connection.open();
    }

    return handshake;
  }

  /**
   * Route one message a client sent.
   *
   * What the function returns goes nowhere, because a route sends its result
   * back only when it has a route response. A message no route takes, and one
   * whose function fails, send the client an error.
   */
  async receive(
    connection: SimWebSocketConnection,
    body: string,
  ): Promise<void> {
    connection.active(this.#simAws.now());

    const { api, stage } = connection;
    const requestId = makeSimWebSocketId();
    const refuse = (message: string): void => {
      connection.post(simWebSocketErrorBody(message, connection, requestId));
    };
    const route = api.routeForMessage(body);

    if (route === undefined) {
      refuse("Forbidden");

      return;
    }

    if (!stage.admits(route.routeKey)) {
      refuse("Too Many Requests");

      return;
    }

    const { routeKey } = route;
    const { kind } = await this.#integration.invoke(
      connection,
      route,
      this.#events.message(connection, { routeKey, requestId, body }),
    );

    if (kind !== "answered") {
      refuse("Internal server error");
    }
  }

  /**
   * Close a connection from either end, and run its `$disconnect` route.
   *
   * The connection has already closed when the route runs, and nothing the
   * function does changes that. Closing a closed connection does nothing.
   */
  async close(
    connection: SimWebSocketConnection,
    close: SimWebSocketClose,
  ): Promise<void> {
    if (!connection.close(close)) {
      return;
    }

    const route = connection.api.routes.findByKey(
      simWebSocketDisconnectRouteKey,
    );

    if (route !== undefined) {
      await this.#integration.invoke(
        connection,
        route,
        this.#events.disconnect(connection, close),
      );
    }
  }

  /**
   * Put a client through the `$connect` route. Its function runs once the
   * route's authorization has admitted the client.
   */
  async #connectThrough(
    route: SimWebSocketRoute,
    connection: SimWebSocketConnection,
    { serviceRequest, headerNames }: SimWebSocketUpgrade,
  ): Promise<SimWebSocketHandshake> {
    const requestId = makeSimWebSocketId();
    const event = this.#events.connect(
      connection,
      serviceRequest.request,
      headerNames,
      requestId,
    );
    const authorization = await this.#authorizer.authorize({
      connection,
      route,
      serviceRequest,
      event,
    });

    if (authorization.kind === "refused") {
      return simWebSocketUnauthorized(connection, requestId, authorization);
    }

    const { admission } = authorization;
    connection.admit(admission);

    return simWebSocketAccepted(
      connection,
      await this.#integration.invoke(connection, route, {
        ...event,
        requestContext: simWebSocketAdmittedContext(
          admission,
          event.requestContext,
        ),
      }),
    );
  }

  /**
   * The stage a URL names on an API, if the API answers on its hostname.
   */
  #stage(
    api: SimWebSocketApi | undefined,
    url: URL,
  ): SimHttpApiStage | undefined {
    const [stageName, ...rest] = simHttpApiPathSegments(url.pathname);

    if (stageName === undefined || rest.length > 0) {
      return undefined;
    }

    return api?.stageAt(url.hostname, stageName);
  }
}
