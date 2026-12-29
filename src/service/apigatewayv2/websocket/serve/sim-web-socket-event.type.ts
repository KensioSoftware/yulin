export type SimWebSocketEventType = "CONNECT" | "MESSAGE" | "DISCONNECT";

/**
 * Who a connection's client is. The members naming an IAM caller are present
 * when the `$connect` route has the authorization type `AWS_IAM`.
 */
export interface SimWebSocketIdentity {
  sourceIp: string;
  userAgent?: string;
  accessKey?: string;
  accountId?: string;
  caller?: string;
  principalOrgId?: string;
  user?: string;
  userArn?: string;
}

/**
 * The `context` a Lambda authorizer returned, and its `principalId`.
 */
export interface SimWebSocketAuthorizerContext {
  principalId: string;
  [name: string]: string;
}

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
  identity: SimWebSocketIdentity;
  /**
   * What the `$connect` route's Lambda authorizer said about the client, with
   * every value as a string. Absent when no Lambda authorizer decided.
   */
  authorizer?: SimWebSocketAuthorizerContext;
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
 * The event a WebSocket API's Lambda authorizer receives. The maps are empty
 * where a `$connect` event leaves them out.
 */
export interface SimWebSocketAuthorizerEvent extends SimWebSocketEventHeaders {
  type: "REQUEST";
  /** The `$connect` route the returned policy has to allow. */
  methodArn: string;
  queryStringParameters: Record<string, string>;
  multiValueQueryStringParameters: Record<string, string[]>;
  stageVariables: Record<string, string>;
  requestContext: SimWebSocketRequestContext;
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
