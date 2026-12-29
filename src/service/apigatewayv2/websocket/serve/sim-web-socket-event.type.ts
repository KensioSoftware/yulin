export type SimWebSocketEventType = "CONNECT" | "MESSAGE" | "DISCONNECT";

/**
 * What every event of a WebSocket connection says about it.
 */
export interface SimWebSocketRequestContext {
  routeKey: string;
  eventType: SimWebSocketEventType;
  extendedRequestId: string;
  requestTime: string;
  messageDirection: "IN";
  stage: string;
  /** When the connection was made, in epoch milliseconds. */
  connectedAt: number;
  requestTimeEpoch: number;
  identity: { sourceIp: string; userAgent?: string };
  requestId: string;
  domainName: string;
  connectionId: string;
  apiId: string;
  /** Present on a message event. */
  messageId?: string;
  /** Present on a disconnect event. */
  disconnectStatusCode?: number;
  /** Present on a disconnect event. */
  disconnectReason?: string;
}

interface SimWebSocketEventHeaders {
  headers: Record<string, string>;
  multiValueHeaders: Record<string, string[]>;
}

/**
 * The event a `$connect` route's function receives.
 */
export interface SimWebSocketConnectEvent extends SimWebSocketEventHeaders {
  queryStringParameters?: Record<string, string>;
  multiValueQueryStringParameters?: Record<string, string[]>;
  stageVariables?: Record<string, string>;
  requestContext: SimWebSocketRequestContext;
  isBase64Encoded: boolean;
}

/**
 * The event a custom route's or the `$default` route's function receives.
 */
export interface SimWebSocketMessageEvent {
  stageVariables?: Record<string, string>;
  requestContext: SimWebSocketRequestContext;
  body: string;
  isBase64Encoded: boolean;
}

/**
 * The event a `$disconnect` route's function receives.
 */
export interface SimWebSocketDisconnectEvent extends SimWebSocketEventHeaders {
  stageVariables?: Record<string, string>;
  requestContext: SimWebSocketRequestContext;
  isBase64Encoded: boolean;
}

/**
 * Any event a WebSocket API sends to a Lambda function. Which one it is shows
 * in `requestContext.eventType`.
 */
export type SimWebSocketEvent =
  | SimWebSocketConnectEvent
  | SimWebSocketMessageEvent
  | SimWebSocketDisconnectEvent;
