import type { SimAwsServiceRequest } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simRoute53LogicalHostname } from "../../../route53/local-name/sim-route53-local-name.js";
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
} from "../route/sim-web-socket-route.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import {
  simWebSocketAccepted,
  simWebSocketErrorBody,
  type SimWebSocketHandshake,
  simWebSocketRefused,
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

  constructor(properties: { readonly simAws: SimAws }) {
    this.#simAws = properties.simAws;
    this.#router = new SimApiGatewayV2Router(properties);
    this.#events = new SimWebSocketEventBuilder({ clock: properties.simAws });
    this.#integration = new SimWebSocketIntegrationInvocation({
      router: this.#router,
    });
  }

  /**
   * Answer a client asking to connect.
   *
   * The `$connect` route runs first, and the connection opens only if it
   * succeeds. An API with no `$connect` route accepts every client.
   */
  async connect(upgrade: SimWebSocketUpgrade): Promise<SimWebSocketHandshake> {
    const { serviceRequest, headerNames, client } = upgrade;
    const { request, sourceIp } = serviceRequest;
    const api = this.#router.routeWebSocket(serviceRequest.target);
    const stage = this.#stage(api, new URL(request.url));

    if (api === undefined || stage === undefined) {
      return simWebSocketRefused(403, "Forbidden");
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
    const route = api.routes.findByKey(simWebSocketConnectRouteKey);
    const handshake =
      route === undefined
        ? ({ kind: "accepted", connection } as const)
        : simWebSocketAccepted(
            connection,
            await this.#integration.invoke(
              connection,
              route,
              this.#events.connect(connection, request, headerNames),
            ),
          );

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
   * The stage a URL names on an API, if the API answers on its hostname.
   */
  #stage(
    api: SimWebSocketApi | undefined,
    url: URL,
  ): SimHttpApiStage | undefined {
    const hostname = simRoute53LogicalHostname(url.hostname);
    const [stageName, ...rest] = simHttpApiPathSegments(url.pathname);

    if (
      api === undefined ||
      stageName === undefined ||
      rest.length > 0 ||
      api.disableExecuteApiEndpoint
    ) {
      return undefined;
    }

    // Another hostname can resolve to the API, and it answers on its own.
    if (hostname !== api.logicalHostname && hostname !== api.hostname) {
      return undefined;
    }

    return api.stages.find(stageName);
  }
}
