import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  authorizerPolicy,
  connectRefusal,
  connectToStage,
  lambdaGuardedApi,
} from "../../../../../../test/apigatewayv2/web-socket-authorizer.js";

describe("Refusing a WebSocket client by its Lambda authorizer", () => {
  it.each<[string, string, Record<string, string>, string]>([
    ["header", "route.request.header.X-Chat-Token", {}, ""],
    [
      "value in the header",
      "route.request.header.X-Chat-Token",
      { "X-Chat-Token": "" },
      "",
    ],
    ["query parameter", "route.request.querystring.token", {}, "?t=1"],
    [
      "value in the query parameter",
      "route.request.querystring.token",
      {},
      "?token=",
    ],
    ["stage variable", "stageVariables.room", {}, ""],
  ])(
    "answers 401 to a client without the %s",
    async (_name, identitySource, headers, query) => {
      // Given an authorizer that identifies clients that way
      const guarded = await lambdaGuardedApi({ identitySource });

      // When a client without it connects
      const error = await connectRefusal(guarded, { headers }, query);

      // Then the function was never asked
      assertIdentical(error.statusCode, 401);
      expect(JSON.parse(error.body)).toStrictEqual({
        message: "Unauthorized",
        connectionId: expect.any(String) as string,
        requestId: expect.any(String) as string,
      });
      assertArrayEmpty(guarded.asked);
    },
  );

  it.each<[string, string, Record<string, string>, string]>([
    [
      "header, in any case",
      "route.request.header.x-chat-token",
      { "X-Chat-Token": "token" },
      "",
    ],
    ["query parameter", "route.request.querystring.token", {}, "?token=token"],
    ["stage variable", "stageVariables.room", {}, ""],
  ])(
    "asks about a client with the %s",
    async (_name, identitySource, headers, query) => {
      // Given an authorizer that identifies clients that way
      const guarded = await lambdaGuardedApi({
        identitySource,
        stageVariables: { room: "lobby" },
      });

      // When a client that has it connects
      await connectToStage(guarded, { headers }, query);

      // Then the function decided about it
      assertArrayLength(guarded.asked, 1);
    },
  );

  it.each<[string, object, string]>([
    [
      "denies the route",
      authorizerPolicy("Deny", "*"),
      "with an explicit deny in an identity-based policy",
    ],
    [
      "allows another route",
      authorizerPolicy("Allow", "arn:aws:execute-api:*:*:*/dev/$default"),
      "because no identity-based policy allows the execute-api:Invoke action",
    ],
    [
      "allows another stage",
      authorizerPolicy("Allow", "arn:aws:execute-api:*:*:*/prod/$connect"),
      "because no identity-based policy allows the execute-api:Invoke action",
    ],
    [
      "allows another action",
      authorizerPolicy("Allow", "*", "execute-api:ManageConnections"),
      "because no identity-based policy allows the execute-api:Invoke action",
    ],
    [
      "denies the client's address",
      {
        Version: "2012-10-17",
        Statement: [
          { Effect: "Allow", Action: "execute-api:Invoke", Resource: "*" },
          {
            Effect: "Deny",
            Action: "execute-api:Invoke",
            Resource: "*",
            Condition: { IpAddress: { "aws:SourceIp": "0.0.0.0/0" } },
          },
        ],
      },
      "with an explicit deny in an identity-based policy",
    ],
  ])(
    "answers 403 to a client whose policy %s",
    async (_name, policyDocument, reason) => {
      // Given an authorizer that returns that policy
      const guarded = await lambdaGuardedApi({
        handler: () => ({ principalId: "client", policyDocument }),
      });

      // When a client connects
      const error = await connectRefusal(guarded);

      // Then the message says how the policy refused it
      assertIdentical(error.statusCode, 403);
      expect(JSON.parse(error.body)).toMatchObject({
        message: `User is not authorized to access this resource ${reason}`,
      });
    },
  );
});
