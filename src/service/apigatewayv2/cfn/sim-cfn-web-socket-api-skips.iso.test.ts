import {
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  ignoredReasons,
  simAwsInEuWest2,
  skippedReason,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import {
  connectToStack,
  deployedWebSocketApi,
} from "../../../../test/apigatewayv2/cfn-web-socket.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimWebSocketEvent } from "../websocket/serve/sim-web-socket-event.type.js";
import { simCfnWebSocketApiTemplateFactory } from "./sim-cfn-web-socket-api-template.factory.js";

describe("What a WebSocket API template deploys without", () => {
  const routes = {
    ConnectRoute: "$connect",
    SendRoute: "sendMessage",
  };

  /** A Lambda authorizer as CDK writes one, with no payload format. */
  const authorizer = {
    Authorizer: {
      Type: "AWS::ApiGatewayV2::Authorizer",
      Properties: {
        ApiId: { Ref: "Api" },
        Name: "token",
        AuthorizerType: "REQUEST",
        AuthorizerUri: { "Fn::GetAtt": ["Handler", "Arn"] },
        IdentitySource: ["route.request.header.Authorization"],
      },
    },
  };

  function skippedIds(stack: SimCfnDeployedStack): Set<string> {
    return new Set(stack.skippedResources.map(({ logicalId }) => logicalId));
  }

  it.each<[string, SimCfnTemplateValueRecord, string]>([
    ["IAM", { AuthorizationType: "AWS_IAM" }, "AuthorizationType 'AWS_IAM'"],
    [
      "a Lambda authorizer",
      { AuthorizationType: "CUSTOM", AuthorizerId: { Ref: "Authorizer" } },
      "its AuthorizerId is Authorizer, which was skipped",
    ],
    [
      "a Lambda authorizer named by its attribute",
      {
        AuthorizationType: "CUSTOM",
        AuthorizerId: { "Fn::GetAtt": ["Authorizer", "AuthorizerId"] },
      },
      "AuthorizationType 'CUSTOM' is not simulated",
    ],
    ["an API key", { ApiKeyRequired: true }, "ApiKeyRequired"],
  ])(
    "refuses every client of a $connect route behind %s",
    async (_name, properties, reason) => {
      // Given a $connect route whose authorization is not simulated
      const simAws = simAwsInEuWest2();
      const stack = await deployHttpApi(
        simAws,
        simCfnWebSocketApiTemplateFactory.make({
          routes,
          routeProperties: { ConnectRoute: properties },
          resources: authorizer,
        }),
      );

      // When a client connects
      const error = await assertThrowsErrorAsync(async () => {
        await connectToStack(simAws, stack);
      });

      // Then the route is skipped, and the refusal says so
      expect(skippedIds(stack)).toStrictEqual(
        new Set(["Authorizer", "ConnectRoute"]),
      );
      assertStringIncludes(
        skippedReason(stack, "ConnectRoute"),
        "Unsupported sim API Gateway v2 CloudFormation Resource Route",
      );
      assertStringIncludes(skippedReason(stack, "ConnectRoute"), reason);
      assertStringIncludes(error.message, "refused with status 501");
      assertStringIncludes(
        error.message,
        "The $connect route ConnectRoute was not deployed",
      );
    },
  );

  it("accepts clients once a $connect route is made", async () => {
    // Given an API whose $connect route was skipped
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        routeProperties: { ConnectRoute: { AuthorizationType: "AWS_IAM" } },
      }),
    );
    const api = deployedWebSocketApi(simAws, stack);
    const [integration] = api.integrations.list();

    // When a test makes one that needs no authorization
    await simAws.apiGatewayV2().createRoute({
      input: {
        ApiId: api.apiId,
        RouteKey: "$connect",
        Target: `integrations/${integration?.integrationId ?? ""}`,
      },
    });

    // Then a client can connect
    const socket = await connectToStack(simAws, stack);
    assertTrue(socket.isOpen);
  });

  it("deploys the other routes beside one with a mock integration", async () => {
    // Given one route onto a function and one onto a mock integration
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        resources: {
          MockIntegration: {
            Type: "AWS::ApiGatewayV2::Integration",
            Properties: {
              ApiId: { Ref: "Api" },
              IntegrationType: "MOCK",
              IntegrationUri: "",
            },
          },
          PingRoute: {
            Type: "AWS::ApiGatewayV2::Route",
            Properties: {
              ApiId: { Ref: "Api" },
              RouteKey: "ping",
              Target: {
                "Fn::Join": ["/", ["integrations", { Ref: "MockIntegration" }]],
              },
            },
          },
        },
      }),
    );

    // When the deployed routes are read back
    const routeKeys = deployedWebSocketApi(simAws, stack)
      .routes.list()
      .map(({ routeKey }) => routeKey);

    // Then only the mock integration and its route are missing
    expect(new Set(routeKeys)).toStrictEqual(
      new Set(["$connect", "$default", "sendMessage"]),
    );
    expect(skippedIds(stack)).toStrictEqual(
      new Set(["MockIntegration", "PingRoute"]),
    );
    assertStringIncludes(
      skippedReason(stack, "MockIntegration"),
      "IntegrationType 'MOCK' is not simulated",
    );
    assertStringIncludes(
      skippedReason(stack, "PingRoute"),
      "its Target is MockIntegration, which was skipped",
    );
  });

  it("creates a route without the response it would return", async () => {
    // Given the Resources CDK writes for a route with returnResponse, and a
    // model for its messages
    const simAws = simAwsInEuWest2();
    const routeKeys: string[] = [];
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        routeProperties: {
          SendRoute: {
            ApiKeyRequired: false,
            RouteResponseSelectionExpression: "$default",
          },
        },
        resources: {
          SendRouteResponse: {
            Type: "AWS::ApiGatewayV2::RouteResponse",
            Properties: {
              ApiId: { Ref: "Api" },
              RouteId: { Ref: "SendRoute" },
              RouteResponseKey: "$default",
            },
          },
          Message: {
            Type: "AWS::ApiGatewayV2::Model",
            Properties: { ApiId: { Ref: "Api" }, Name: "Message", Schema: {} },
          },
        },
      }),
      [
        {
          logicalId: "Handler",
          handler: ({ requestContext }: SimWebSocketEvent) => {
            routeKeys.push(requestContext.routeKey);

            return { statusCode: 200, body: "received" };
          },
        },
      ],
    );

    // When a client sends a message to that route
    const socket = await connectToStack(simAws, stack);
    await socket.send(JSON.stringify({ action: "sendMessage" }));

    // Then the route ran, and what it was deployed without is recorded
    expect(routeKeys).toStrictEqual(["$connect", "sendMessage"]);
    expect(socket.messages).toStrictEqual([]);
    expect(skippedIds(stack)).toStrictEqual(
      new Set(["Message", "SendRouteResponse"]),
    );
    assertStringIncludes(
      ignoredReasons(stack).join("\n"),
      "RouteResponseSelectionExpression",
    );
  });

  it("creates a stage without its access log", async () => {
    // Given a stage writing an access log
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        stageProperties: {
          AccessLogSettings: {
            DestinationArn:
              "arn:aws:logs:eu-west-2:111111111111:log-group:chat",
            Format: "$context.requestId",
          },
        },
      }),
    );

    // When a client connects to it
    const socket = await connectToStack(simAws, stack);

    // Then the stage serves it, and the settings are recorded
    assertTrue(socket.isOpen);
    expect(ignoredReasons(stack)).toStrictEqual([
      "Stage AWS::ApiGatewayV2::Stage property AccessLogSettings is not " +
        "simulated on a WebSocket API. The stage is created without an " +
        "access log.",
    ]);
  });

  it("skips a $default stage", async () => {
    // Given a stage with the name an HTTP API serves with no path
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        stageProperties: { StageName: "$default" },
      }),
    );

    // Then the API deploys without it
    expect(skippedIds(stack)).toStrictEqual(new Set(["Stage"]));
    assertStringIncludes(
      skippedReason(stack, "Stage"),
      "A WebSocket API has no $default stage",
    );
    expect(deployedWebSocketApi(simAws, stack).stages.list()).toStrictEqual([]);
  });
});
