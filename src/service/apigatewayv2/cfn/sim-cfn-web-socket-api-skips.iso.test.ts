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
import { simCfnWebSocketApiTemplateFactory } from "./sim-cfn-web-socket-api-template.factory.js";

describe("What a WebSocket API template deploys without", () => {
  const routes = {
    ConnectRoute: "$connect",
    SendRoute: "sendMessage",
  };

  /** A Lambda authorizer with an identity source that is not simulated. */
  const authorizer = {
    Authorizer: {
      Type: "AWS::ApiGatewayV2::Authorizer",
      Properties: {
        ApiId: { Ref: "Api" },
        Name: "token",
        AuthorizerType: "REQUEST",
        AuthorizerUri: { "Fn::GetAtt": ["Handler", "Arn"] },
        IdentitySource: ["context.identity.sourceIp"],
      },
    },
  };

  function skippedIds(stack: SimCfnDeployedStack): Set<string> {
    return new Set(stack.skippedResources.map(({ logicalId }) => logicalId));
  }

  it.each<[string, SimCfnTemplateValueRecord, string]>([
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
      "its AuthorizerId is Authorizer, which was skipped",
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
        routeProperties: { ConnectRoute: { ApiKeyRequired: true } },
      }),
    );
    const api = deployedWebSocketApi(simAws, stack);
    const [integration] = api.integrations.list();

    // When a test makes one that needs no API key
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

  it("deploys the other routes beside one with an AWS integration", async () => {
    // Given one route onto a function and one onto an AWS service
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        resources: {
          AwsIntegration: {
            Type: "AWS::ApiGatewayV2::Integration",
            Properties: {
              ApiId: { Ref: "Api" },
              IntegrationType: "AWS",
              IntegrationUri: "arn:aws:apigateway:eu-west-2:sqs:path/queue",
            },
          },
          QueueRoute: {
            Type: "AWS::ApiGatewayV2::Route",
            Properties: {
              ApiId: { Ref: "Api" },
              RouteKey: "queue",
              Target: {
                "Fn::Join": ["/", ["integrations", { Ref: "AwsIntegration" }]],
              },
            },
          },
          QueueRouteResponse: {
            Type: "AWS::ApiGatewayV2::RouteResponse",
            Properties: {
              ApiId: { Ref: "Api" },
              RouteId: { Ref: "QueueRoute" },
              RouteResponseKey: "$default",
            },
          },
        },
      }),
    );

    // When the deployed routes are read back
    const routeKeys = deployedWebSocketApi(simAws, stack)
      .routes.list()
      .map(({ routeKey }) => routeKey);

    // Then only the AWS integration and what needs it are missing
    expect(new Set(routeKeys)).toStrictEqual(
      new Set(["$connect", "$default", "sendMessage"]),
    );
    expect(skippedIds(stack)).toStrictEqual(
      new Set(["AwsIntegration", "QueueRoute", "QueueRouteResponse"]),
    );
    assertStringIncludes(
      skippedReason(stack, "AwsIntegration"),
      "IntegrationType 'AWS' is not simulated",
    );
    assertStringIncludes(
      skippedReason(stack, "QueueRoute"),
      "its Target is AwsIntegration, which was skipped",
    );
    assertStringIncludes(
      skippedReason(stack, "QueueRouteResponse"),
      "its RouteId is QueueRoute, which was skipped",
    );
  });

  it("creates a route without its model or its mapping templates", async () => {
    // Given the templates of a mock integration, and the model and
    // integration response that go with one
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes,
        integrationProperties: {
          IntegrationType: "MOCK",
          IntegrationUri: "",
          RequestTemplates: { "200": '{"statusCode":200}' },
          TemplateSelectionExpression: "200",
        },
        resources: {
          Message: {
            Type: "AWS::ApiGatewayV2::Model",
            Properties: { ApiId: { Ref: "Api" }, Name: "Message", Schema: {} },
          },
          MockResponse: {
            Type: "AWS::ApiGatewayV2::IntegrationResponse",
            Properties: {
              ApiId: { Ref: "Api" },
              IntegrationId: { Ref: "Integration" },
              IntegrationResponseKey: "$default",
            },
          },
        },
      }),
    );

    // When a client connects
    const socket = await connectToStack(simAws, stack);

    // Then the mock accepted it, and what is missing is recorded
    assertTrue(socket.isOpen);
    expect(skippedIds(stack)).toStrictEqual(
      new Set(["Message", "MockResponse"]),
    );
    const ignored = ignoredReasons(stack).join("\n");
    assertStringIncludes(ignored, "property RequestTemplates is not");
    assertStringIncludes(ignored, "property TemplateSelectionExpression is");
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
