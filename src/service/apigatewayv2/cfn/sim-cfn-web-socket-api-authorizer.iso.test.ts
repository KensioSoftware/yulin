import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  deployHttpApiFailure,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import { deployedWebSocketApi } from "../../../../test/apigatewayv2/cfn-web-socket.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import type { SimAwsWebSocket } from "../../../serve/http/web-socket/sim-aws-web-socket.js";
import { SimAwsWebSocketRefused } from "../../../serve/http/web-socket/sim-aws-web-socket.error.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimWebSocketAuthorizerEvent } from "../websocket/serve/sim-web-socket-event.type.js";
import { simCfnWebSocketApiTemplateFactory } from "./sim-cfn-web-socket-api-template.factory.js";

describe("Deploying a WebSocket API authorizer from CloudFormation", () => {
  /** The routes' function, which is also the authorizer's. */
  const handlerSource = `
exports.handler = async (event) =>
  event.type === "REQUEST"
    ? {
        principalId: "client",
        policyDocument: {
          Version: "2012-10-17",
          Statement: [
            {
              Effect:
                event.queryStringParameters.token === "open" ? "Allow" : "Deny",
              Action: "execute-api:Invoke",
              Resource: event.methodArn,
            },
          ],
        },
      }
    : { statusCode: 200 };
`;

  /** The Resource CDK's WebSocketLambdaAuthorizer writes. */
  function authorizer(
    properties: SimCfnTemplateValueRecord = {},
  ): SimCfnTemplateValueRecord {
    return {
      Authorizer: {
        Type: "AWS::ApiGatewayV2::Authorizer",
        Properties: {
          ApiId: { Ref: "Api" },
          Name: "token",
          AuthorizerType: "REQUEST",
          AuthorizerUri: {
            "Fn::Join": [
              "",
              [
                "arn:aws:apigateway:",
                { Ref: "AWS::Region" },
                ":lambda:path/2015-03-31/functions/",
                { "Fn::GetAtt": ["Handler", "Arn"] },
                "/invocations",
              ],
            ],
          },
          IdentitySource: ["route.request.querystring.token"],
          ...properties,
        },
      },
    };
  }

  async function connect(
    simAws: SimAws,
    stack: SimCfnDeployedStack,
    query: string,
  ): Promise<SimAwsWebSocket> {
    const { apiEndpoint } = deployedWebSocketApi(simAws, stack);

    return await new SimAwsHttp({ simAws }).connectWebSocket(
      `${apiEndpoint}/dev${query}`,
    );
  }

  async function refusedStatus(
    simAws: SimAws,
    stack: SimCfnDeployedStack,
    query: string,
  ): Promise<number> {
    const error = await assertThrowsErrorAsync(async () => {
      await connect(simAws, stack, query);
    });
    assertInstanceOf(error, SimAwsWebSocketRefused);

    return error.statusCode;
  }

  it.each<[string, SimCfnTemplateValueRecord]>([
    ["Ref", { Ref: "Authorizer" }],
    ["Fn::GetAtt", { "Fn::GetAtt": ["Authorizer", "AuthorizerId"] }],
  ])(
    "guards a $connect route naming its authorizer by %s",
    async (_name, AuthorizerId) => {
      // Given a template whose $connect route has a Lambda authorizer
      const simAws = simAwsInEuWest2();
      const stack = await deployHttpApi(
        simAws,
        simCfnWebSocketApiTemplateFactory.make({
          handlerSource,
          routes: { ConnectRoute: "$connect" },
          routeProperties: {
            ConnectRoute: { AuthorizationType: "CUSTOM", AuthorizerId },
          },
          resources: authorizer(),
        }),
      );

      // When clients connect with a good token, a bad one and none
      const socket = await connect(simAws, stack, "?token=open");
      const denied = await refusedStatus(simAws, stack, "?token=other");
      const missing = await refusedStatus(simAws, stack, "");

      // Then the first alone is connected
      assertTrue(socket.isOpen);
      assertIdentical(denied, 403);
      assertIdentical(missing, 401);
      expect(stack.skippedResources).toStrictEqual([]);
    },
  );

  it("creates an authorizer without its HTTP API options", async () => {
    // Given an authorizer stating options AWS documents for HTTP APIs
    const simAws = simAwsInEuWest2();
    const asked: SimWebSocketAuthorizerEvent[] = [];
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes: { ConnectRoute: "$connect" },
        routeProperties: {
          ConnectRoute: {
            AuthorizationType: "CUSTOM",
            AuthorizerId: { Ref: "Authorizer" },
          },
        },
        resources: authorizer({
          AuthorizerPayloadFormatVersion: "2.0",
          AuthorizerResultTtlInSeconds: 300,
          EnableSimpleResponses: true,
        }),
      }),
      [
        {
          logicalId: "Handler",
          handler: (event: SimWebSocketAuthorizerEvent) => {
            asked.push(event);

            return { isAuthorized: true };
          },
        },
      ],
    );

    // When a client connects, and the function returns a simple response
    const status = await refusedStatus(simAws, stack, "?token=open");

    // Then the client is refused, because a WebSocket API needs a policy
    assertIdentical(status, 500);
    expect(asked).toMatchObject([{ type: "REQUEST" }]);

    // And the stack says what the authorizer was created without
    const reasons = ignoredReasons(stack).join("\n");
    assertStringIncludes(reasons, "AuthorizerPayloadFormatVersion");
    assertStringIncludes(reasons, "AuthorizerResultTtlInSeconds");
    assertStringIncludes(reasons, "EnableSimpleResponses");
  });

  it("guards a $connect route with IAM", async () => {
    // Given the one property CDK's WebSocketIamAuthorizer writes
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes: { ConnectRoute: "$connect" },
        routeProperties: { ConnectRoute: { AuthorizationType: "AWS_IAM" } },
      }),
    );

    // When a client connects without signing, then it is refused
    assertIdentical(await refusedStatus(simAws, stack, ""), 403);
    expect(stack.skippedResources).toStrictEqual([]);
  });

  it("fails a stack that authorizes another route", async () => {
    // Given a template with IAM authorization on a message route
    const simAws = simAwsInEuWest2();

    // When it is deployed
    const error = await deployHttpApiFailure(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes: { SendRoute: "sendMessage" },
        routeProperties: { SendRoute: { AuthorizationType: "AWS_IAM" } },
      }),
    );

    // Then it fails as the real deployment would
    assertStringIncludes(
      error.message,
      "authorization is restricted to the $connect route only",
    );
  });

  it("deletes an authorizer with its stack", async () => {
    // Given a deployed authorizer
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({ resources: authorizer() }),
    );
    const api = deployedWebSocketApi(simAws, stack);
    assertArrayLength(api.authorizers.list(), 1);

    // When the stack is deleted
    await stack.teardown();

    // Then the authorizer is gone
    expect(api.authorizers.list()).toStrictEqual([]);
  });
});
