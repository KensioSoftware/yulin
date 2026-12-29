import { simAwsProxiedTraceId } from "../../../../serve/http/sim-aws-proxied-connection.js";
import { simProxyEventTime } from "../../../../serve/proxy/sim-proxy-event-time.js";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimWebSocketClose } from "../connection/sim-web-socket-client.type.js";
import {
  makeSimWebSocketId,
  type SimWebSocketConnection,
} from "../connection/sim-web-socket-connection.js";
import {
  simWebSocketConnectRouteKey,
  simWebSocketDisconnectRouteKey,
} from "../route/sim-web-socket-route.js";
import { simWebSocketAdmittedContext } from "./auth/sim-web-socket-admitted-context.js";
import {
  simWebSocketConnectHeaders,
  simWebSocketConnectQueryString,
  simWebSocketDisconnectHeaders,
} from "./sim-web-socket-event-headers.js";
import type {
  SimWebSocketConnectEvent,
  SimWebSocketDisconnectEvent,
  SimWebSocketEventType,
  SimWebSocketMessageEvent,
  SimWebSocketRequestContext,
} from "./sim-web-socket-event.type.js";

interface SimWebSocketMessageInput {
  /** Empty for a message no route takes. */
  readonly routeKey: string;
  readonly body: string;
}

/**
 * Builds the events a WebSocket API sends to its Lambda functions.
 *
 * https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-integration-requests.html
 */
export class SimWebSocketEventBuilder {
  readonly #clock: SimClock;

  constructor(properties: { readonly clock: SimClock }) {
    this.#clock = properties.clock;
  }

  /**
   * The event for a client asking to connect, before anything authorized it.
   */
  connect(
    connection: SimWebSocketConnection,
    request: Request,
    headerNames: readonly string[],
  ): SimWebSocketConnectEvent {
    const headers = simWebSocketConnectHeaders(request, headerNames, {
      domainName: connection.domainName,
      sourceIp: connection.sourceIp,
      traceId: simAwsProxiedTraceId(connection.connectedAt),
    });

    return {
      headers: headers.single,
      multiValueHeaders: headers.multi,
      ...simWebSocketConnectQueryString(request),
      ...this.#stageVariables(connection),
      requestContext: this.#context(connection, {
        routeKey: simWebSocketConnectRouteKey,
        eventType: "CONNECT",
      }),
      isBase64Encoded: false,
    };
  }

  /**
   * The event for a message a client sent.
   */
  message(
    connection: SimWebSocketConnection,
    input: SimWebSocketMessageInput,
  ): SimWebSocketMessageEvent {
    return {
      ...this.#stageVariables(connection),
      requestContext: {
        ...this.#context(connection, {
          routeKey: input.routeKey,
          eventType: "MESSAGE",
        }),
        messageId: makeSimWebSocketId(),
      },
      body: input.body,
      isBase64Encoded: false,
    };
  }

  /**
   * The event for a connection that has closed.
   */
  disconnect(
    connection: SimWebSocketConnection,
    close: SimWebSocketClose,
  ): SimWebSocketDisconnectEvent {
    const headers = simWebSocketDisconnectHeaders(connection.domainName);

    return {
      headers: headers.single,
      multiValueHeaders: headers.multi,
      ...this.#stageVariables(connection),
      requestContext: {
        ...this.#context(connection, {
          routeKey: simWebSocketDisconnectRouteKey,
          eventType: "DISCONNECT",
        }),
        disconnectStatusCode: close.code,
        disconnectReason: close.reason,
      },
      isBase64Encoded: false,
    };
  }

  #stageVariables(connection: SimWebSocketConnection): {
    stageVariables?: Record<string, string>;
  } {
    const { stageVariables } = connection.stage;

    return Object.keys(stageVariables).length === 0
      ? {}
      : { stageVariables: { ...stageVariables } };
  }

  #context(
    connection: SimWebSocketConnection,
    request: {
      readonly routeKey: string;
      readonly eventType: SimWebSocketEventType;
    },
  ): SimWebSocketRequestContext {
    const now = this.#clock.now();
    const requestId = makeSimWebSocketId();

    return simWebSocketAdmittedContext(connection.admission, {
      routeKey: request.routeKey,
      eventType: request.eventType,
      extendedRequestId: requestId,
      requestTime: simProxyEventTime(now),
      messageDirection: "IN",
      stage: connection.stage.stageName,
      connectedAt: connection.connectedAt.getTime(),
      requestTimeEpoch: now.getTime(),
      identity: {
        sourceIp: connection.sourceIp,
        ...(connection.userAgent !== undefined && {
          userAgent: connection.userAgent,
        }),
      },
      requestId,
      domainName: connection.domainName,
      connectionId: connection.connectionId,
      apiId: connection.api.apiId,
    });
  }
}
