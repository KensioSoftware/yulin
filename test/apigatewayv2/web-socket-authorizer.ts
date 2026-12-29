/**
 * Helpers the WebSocket API authorizer tests share, for an API with a guarded
 * `$connect` route and for the refusals it answers.
 */

import {
  assertArrayEmpty,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";

import { SimAwsHttp } from "../../src/serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../src/serve/http/web-socket/sim-aws-web-socket.js";
import type { SimAwsWebSocketOptions } from "../../src/serve/http/web-socket/sim-aws-web-socket-connector.js";
import { SimAwsWebSocketRefused } from "../../src/serve/http/web-socket/sim-aws-web-socket.error.js";
import { simWebSocketAuthorizerFactory } from "../../src/service/apigatewayv2/websocket/authorizer/sim-web-socket-authorizer.factory.js";
import { simWebSocketConnectRouteFactory } from "../../src/service/apigatewayv2/websocket/route/sim-web-socket-connect-route.factory.js";
import type {
  SimWebSocketAuthorizerEvent,
  SimWebSocketEvent,
} from "../../src/service/apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import type { SimWebSocketApi } from "../../src/service/apigatewayv2/websocket/sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../../src/service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../src/service/aws/sim-aws.js";

export interface GuardedWebSocketApi {
  readonly simAws: SimAws;
  readonly api: SimWebSocketApi;
  /** Every event the routes' function was invoked with. */
  readonly events: SimWebSocketEvent[];
}

export interface LambdaGuardedWebSocketApi extends GuardedWebSocketApi {
  readonly authorizerId: string;
  /** Every event the authorizer's function was invoked with. */
  readonly asked: SimWebSocketAuthorizerEvent[];
}

interface LambdaGuardInput {
  /** The authorizer's function code. */
  readonly handler?: (event: SimWebSocketAuthorizerEvent) => unknown;
  readonly identitySource?: string;
  readonly invokePermission?: boolean;
  readonly stageVariables?: Record<string, string>;
}

/** The headers of a client with a token. */
export const tokenHeaders = { "X-Chat-Token": "token" };

/** A policy document with one statement. */
export function authorizerPolicy(
  Effect: string,
  Resource: string,
  Action = "execute-api:Invoke",
): object {
  return {
    Version: "2012-10-17",
    Statement: [{ Effect, Action, Resource }],
  };
}

async function unguardedApi(
  stageVariables: Record<string, string>,
): Promise<GuardedWebSocketApi> {
  const simAws = new SimAws();
  const events: SimWebSocketEvent[] = [];
  const api = await simWebSocketApiLambdaProxyFactory.make(
    {
      routeKeys: ["$default", "$disconnect"],
      stageVariables,
      handler: (event) => {
        events.push(event);

        return { statusCode: 200 };
      },
    },
    simAws,
  );

  return { simAws, api, events };
}

/**
 * A new API whose clients all go through a Lambda authorizer. The authorizer
 * admits every client it is asked about, unless a test gives it a handler.
 */
export async function lambdaGuardedApi({
  handler = ({ methodArn }): unknown => ({
    principalId: "client",
    policyDocument: authorizerPolicy("Allow", methodArn),
  }),
  stageVariables = {},
  ...rest
}: LambdaGuardInput = {}): Promise<LambdaGuardedWebSocketApi> {
  const guarded = await unguardedApi(stageVariables);
  const asked: SimWebSocketAuthorizerEvent[] = [];
  const { AuthorizerId } = await simWebSocketAuthorizerFactory.make(
    {
      ...rest,
      handler: (event) => {
        asked.push(structuredClone(event));

        return handler(event);
      },
    },
    guarded,
  );
  await simWebSocketConnectRouteFactory.make(
    { authorizationType: "CUSTOM", authorizerId: AuthorizerId },
    guarded,
  );

  return { ...guarded, asked, authorizerId: AuthorizerId };
}

/**
 * A new API whose `$connect` route has the authorization type `AWS_IAM`.
 */
export async function iamGuardedApi(): Promise<GuardedWebSocketApi> {
  const guarded = await unguardedApi({});
  await simWebSocketConnectRouteFactory.make(
    { authorizationType: "AWS_IAM" },
    guarded,
  );

  return guarded;
}

/**
 * Connect to the `dev` stage of an API, with a token unless a test states its
 * own headers.
 */
export async function connectToStage(
  { simAws, api }: GuardedWebSocketApi,
  options?: SimAwsWebSocketOptions,
  query = "",
): Promise<SimAwsWebSocket> {
  return await new SimAwsHttp({ simAws }).connectWebSocket(
    `${api.apiEndpoint}/dev${query}`,
    options ?? { headers: tokenHeaders },
  );
}

/**
 * Try to connect, check that nothing opened and no route ran, and give back
 * the refusal.
 */
export async function connectRefusal(
  guarded: GuardedWebSocketApi,
  options?: SimAwsWebSocketOptions,
  query?: string,
): Promise<SimAwsWebSocketRefused> {
  const error = await assertThrowsErrorAsync(async () => {
    await connectToStage(guarded, options, query);
  });
  assertInstanceOf(error, SimAwsWebSocketRefused);
  assertArrayEmpty(guarded.api.connections.list());
  assertArrayEmpty(guarded.events);

  return error;
}
