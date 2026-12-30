import type { SimAwsServiceRequest } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simHttpApiPathSegments } from "../../api/route/path/sim-http-api-path-segments.js";
import { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import type {
  SimWebSocketClient,
  SimWebSocketClose,
} from "../connection/sim-web-socket-client.type.js";
import { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import { isSimWebSocketMessageTooLarge } from "../connection/sim-web-socket-message-size.js";
import {
  simWebSocketConnectRouteKey,
  simWebSocketDisconnectRouteKey,
  type SimWebSocketRoute,
} from "../route/sim-web-socket-route.js";
import { simWebSocketAdmittedContext } from "./auth/sim-web-socket-admitted-context.js";
import { SimWebSocketConnectAuthorizer } from "./auth/sim-web-socket-connect-authorizer.js";
import {
  simWebSocketAccepted,
  simWebSocketErrorBody,
  type SimWebSocketHandshake,
  simWebSocketRefused,
  simWebSocketUnauthorized,
} from "./sim-web-socket-handshake.js";
import {
  SimWebSocketAccessLog,
  type SimWebSocketIntegrationOutcome,
  type SimWebSocketOutcome,
} from "./sim-web-socket-access-log.js";
import { SimWebSocketAddressResolver } from "./sim-web-socket-address.js";
import type {
  SimWebSocketConnectEvent,
  SimWebSocketEvent,
} from "./sim-web-socket-event.type.js";
import { SimWebSocketEventBuilder } from "./sim-web-socket-event-builder.js";
import { simWebSocketRouteReply } from "./sim-web-socket-route-reply.js";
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
  readonly #addresses: SimWebSocketAddressResolver;
  readonly #events: SimWebSocketEventBuilder;
  readonly #integration: SimWebSocketIntegrationInvocation;
  readonly #authorizer: SimWebSocketConnectAuthorizer;
  readonly #accessLog: SimWebSocketAccessLog;

  constructor(properties: { readonly simAws: SimAws }) {
    this.#simAws = properties.simAws;
    const router = new SimApiGatewayV2Router(properties);
    this.#addresses = new SimWebSocketAddressResolver({ router });
    this.#events = new SimWebSocketEventBuilder({ clock: properties.simAws });
    this.#integration = new SimWebSocketIntegrationInvocation({ router });
    this.#authorizer = new SimWebSocketConnectAuthorizer({ router });
    this.#accessLog = new SimWebSocketAccessLog(properties);
  }

  /**
   * Answer a client asking to connect.
   *
   * The `$connect` route authorizes the client and runs first, and the
   * connection opens only if both succeed. An API with no `$connect` route
   * accepts every client, unless a template declared one that could not be
   * deployed.
   */
  async connect(upgrade: SimWebSocketUpgrade): Promise<SimWebSocketHandshake> {
    const { serviceRequest, headerNames, client } = upgrade;
    const { request, sourceIp, target } = serviceRequest;
    const url = new URL(request.url);
    const address = this.#addresses.resolve(
      target,
      url.hostname,
      simHttpApiPathSegments(url.pathname),
    );

    if (address === undefined || address.path.length > 0) {
      return simWebSocketRefused(403, "Forbidden");
    }

    const { api, stage, domainName } = address;
    const route = api.routes.findByKey(simWebSocketConnectRouteKey);

    if (route === undefined && api.clientRefusal !== undefined) {
      return simWebSocketRefused(501, api.clientRefusal);
    }

    const connection = new SimWebSocketConnection({
      api,
      stage,
      domainName,
      client,
      connectedAt: this.#simAws.now(),
      sourceIp,
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    const event = this.#events.connect(connection, request, headerNames);
    const { handshake, integration } = stage.admits(simWebSocketConnectRouteKey)
      ? await this.#connectThrough(route, connection, serviceRequest, event)
      : { handshake: simWebSocketRefused(429, "Too Many Requests") };

    if (handshake.kind === "accepted") {
      connection.open(async () => {
        await this.close(connection, { code: 1001, reason: "Going away" });
      });
    }

    this.#accessLog.record(connection, event, {
      ...(handshake.kind === "accepted"
        ? { status: 200 }
        : { status: handshake.statusCode, errorMessage: handshake.message }),
      integration,
    });

    return handshake;
  }

  /**
   * Route one message a client sent.
   *
   * A route with a route response sends its integration's result back. A
   * message no route takes, and one whose function fails, send the client an
   * error. A message over the size limit closes the connection.
   */
  async receive(
    connection: SimWebSocketConnection,
    body: string,
  ): Promise<void> {
    if (isSimWebSocketMessageTooLarge(body)) {
      await this.close(connection, { code: 1009, reason: "Message too big" });

      return;
    }

    connection.active();

    const route = connection.api.routeForMessage(body);
    const event = this.#events.message(connection, {
      routeKey: route?.routeKey ?? "",
      body,
    });
    const { reply, ...outcome } = await this.#answer(connection, route, event);
    const message =
      outcome.errorMessage === undefined
        ? reply
        : simWebSocketErrorBody(
            outcome.errorMessage,
            connection,
            event.requestContext.requestId,
          );

    if (message !== undefined) {
      connection.post(message);
    }

    this.#accessLog.record(connection, event, outcome);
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
    const event = this.#events.disconnect(connection, close);
    const integration =
      route === undefined
        ? undefined
        : await this.#invoke(connection, route, event);
    const failed =
      integration !== undefined && integration.invocation.kind !== "answered";

    this.#accessLog.record(connection, event, {
      status: failed ? 500 : 200,
      integration,
    });
  }

  /**
   * Put a client through the `$connect` route. Its function runs once the
   * route's authorization has admitted the client.
   */
  async #connectThrough(
    route: SimWebSocketRoute | undefined,
    connection: SimWebSocketConnection,
    serviceRequest: SimAwsServiceRequest,
    event: SimWebSocketConnectEvent,
  ): Promise<{
    readonly handshake: SimWebSocketHandshake;
    readonly integration?: SimWebSocketIntegrationOutcome;
  }> {
    if (route === undefined) {
      return { handshake: { kind: "accepted", connection } };
    }

    const authorization = await this.#authorizer.authorize({
      connection,
      route,
      serviceRequest,
      event,
    });

    if (authorization.kind === "refused") {
      const { requestId } = event.requestContext;

      return {
        handshake: simWebSocketUnauthorized(
          connection,
          requestId,
          authorization,
        ),
      };
    }

    const { admission } = authorization;
    connection.admit(admission);

    const integration = await this.#invoke(connection, route, {
      ...event,
      requestContext: simWebSocketAdmittedContext(
        admission,
        event.requestContext,
      ),
    });

    return {
      handshake: simWebSocketAccepted(connection, integration.invocation),
      integration,
    };
  }

  /**
   * What a message's route makes of it, and the reply to send if it has one.
   */
  async #answer(
    connection: SimWebSocketConnection,
    route: SimWebSocketRoute | undefined,
    event: SimWebSocketEvent,
  ): Promise<SimWebSocketOutcome & { readonly reply?: string | undefined }> {
    if (route === undefined) {
      return { status: 403, errorMessage: "Forbidden" };
    }

    if (!connection.stage.admits(route.routeKey)) {
      return { status: 429, errorMessage: "Too Many Requests" };
    }

    const integration = await this.#invoke(connection, route, event);
    const reply = simWebSocketRouteReply(route, integration.invocation);

    return reply.kind === "failed"
      ? { status: 500, errorMessage: "Internal server error", integration }
      : { status: 200, reply: reply.body, integration };
  }

  async #invoke(
    connection: SimWebSocketConnection,
    route: SimWebSocketRoute,
    event: SimWebSocketEvent,
  ): Promise<SimWebSocketIntegrationOutcome> {
    const startedAt = this.#simAws.now().getTime();
    const invocation = await this.#integration.invoke(connection, route, event);

    return { invocation, latency: this.#simAws.now().getTime() - startedAt };
  }
}
