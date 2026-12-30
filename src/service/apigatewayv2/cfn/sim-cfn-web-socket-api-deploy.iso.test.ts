import {
  assertFalse,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  deployHttpApiFailure,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import {
  connectToStack,
  deployedWebSocketApi,
  stringOutput,
} from "../../../../test/apigatewayv2/cfn-web-socket.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import type { SimWebSocketEvent } from "../websocket/serve/sim-web-socket-event.type.js";
import { simWebSocketApiLambdaProxyFactory } from "../websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { simCfnWebSocketApiTemplateFactory } from "./sim-cfn-web-socket-api-template.factory.js";

describe("Deploying a WebSocket API from CloudFormation", () => {
  const chatRoutes = {
    ConnectRoute: "$connect",
    DisconnectRoute: "$disconnect",
    SendRoute: "sendMessage",
  };

  it("serves a connection from $connect through $disconnect", async () => {
    // Given a deployed API whose handler records the events it is sent
    const simAws = simAwsInEuWest2();
    const events: SimWebSocketEvent[] = [];
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({ routes: chatRoutes }),
      [
        {
          logicalId: "Handler",
          handler: (event: SimWebSocketEvent) => {
            events.push(event);

            return { statusCode: 200 };
          },
        },
      ],
    );

    // When a client connects, sends a message and closes
    const socket = await connectToStack(simAws, stack);
    await socket.send(JSON.stringify({ action: "sendMessage" }));
    await socket.close();

    // Then each step reached the route the template declares for it
    expect(
      events.map(({ requestContext }) => requestContext.routeKey),
    ).toStrictEqual(["$connect", "sendMessage", "$disconnect"]);
    expect(stack.skippedResources).toStrictEqual([]);
  });

  it("replies on a route with a route response", async () => {
    // Given the Resources CDK writes for a route with returnResponse
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        handlerSource:
          "exports.handler = async () => ({ statusCode: 200, body: 'hi' });",
        routes: chatRoutes,
        routeProperties: {
          SendRoute: { RouteResponseSelectionExpression: "$default" },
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
        },
        outputs: {
          ResponseRef: { Value: { Ref: "SendRouteResponse" } },
          ResponseId: {
            Value: { "Fn::GetAtt": ["SendRouteResponse", "RouteResponseId"] },
          },
        },
      }),
    );

    // When a client sends a message to that route and to another
    const socket = await connectToStack(simAws, stack);
    await socket.send(JSON.stringify({ action: "sendMessage" }));
    await socket.send(JSON.stringify({ action: "other" }));

    // Then the two-way route alone replied
    expect(socket.messages).toStrictEqual(["hi"]);
    expect(stack.skippedResources).toStrictEqual([]);
    expect(ignoredReasons(stack)).toStrictEqual([]);

    // And the template can name the response, and take it away again
    assertIdentical(
      stringOutput(stack, "ResponseId"),
      stringOutput(stack, "ResponseRef"),
    );
    await stack.teardown();
    assertIdentical(
      stack.getResource("SendRouteResponse")?.status,
      "DELETE_COMPLETE",
    );
  });

  it("refuses the client when no permission covers the API", async () => {
    // Given a template whose permission names some other API
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        routes: chatRoutes,
        resources: {
          HandlerPermission: {
            Type: "AWS::Lambda::Permission",
            Properties: {
              Action: "lambda:InvokeFunction",
              FunctionName: { "Fn::GetAtt": ["Handler", "Arn"] },
              Principal: "apigateway.amazonaws.com",
              SourceArn:
                "arn:aws:execute-api:eu-west-2:111111111111:otherapi/*",
            },
          },
        },
      }),
    );

    // When a client connects
    const error = await assertThrowsErrorAsync(async () => {
      await connectToStack(simAws, stack);
    });

    // Then the $connect route could not invoke its function
    assertStringIncludes(error.message, "refused with status 500");
  });

  it("resolves Ref and Fn::GetAtt for each Resource type", async () => {
    // Given a template publishing the return values of every Resource
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        outputs: {
          ApiIdAttribute: { Value: { "Fn::GetAtt": ["Api", "ApiId"] } },
          ApiEndpoint: { Value: { "Fn::GetAtt": ["Api", "ApiEndpoint"] } },
          ExecuteApiArn: { Value: { "Fn::GetAtt": ["Api", "ExecuteApiArn"] } },
          IntegrationRef: { Value: { Ref: "Integration" } },
          IntegrationIdAttribute: {
            Value: { "Fn::GetAtt": ["Integration", "IntegrationId"] },
          },
          RouteRef: { Value: { Ref: "DefaultRoute" } },
          RouteIdAttribute: {
            Value: { "Fn::GetAtt": ["DefaultRoute", "RouteId"] },
          },
          StageRef: { Value: { Ref: "Stage" } },
        },
      }),
    );

    // When the deployed API is read back
    const api = deployedWebSocketApi(simAws, stack);
    const [route] = api.routes.list();
    const [integration] = api.integrations.list();

    // Then each value names the part CloudFormation says it names
    assertIdentical(stringOutput(stack, "ApiIdAttribute"), api.apiId);
    assertIdentical(
      stringOutput(stack, "ApiEndpoint"),
      `wss://${api.apiId}.execute-api.eu-west-2.amazonaws.com`,
    );
    assertIdentical(
      stringOutput(stack, "ExecuteApiArn"),
      `arn:aws:execute-api:eu-west-2:${simAws.defaultAccountId}:${api.apiId}`,
    );
    assertIdentical(
      stringOutput(stack, "IntegrationRef"),
      integration?.integrationId,
    );
    assertIdentical(
      stringOutput(stack, "IntegrationIdAttribute"),
      integration?.integrationId,
    );
    assertIdentical(stringOutput(stack, "RouteRef"), route?.routeId);
    assertIdentical(stringOutput(stack, "RouteIdAttribute"), route?.routeId);
    assertIdentical(stringOutput(stack, "StageRef"), "dev");
  });

  it("serves the address a template builds from AWS::URLSuffix", async () => {
    // Given a template publishing the stage URL the way CDK writes it
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        outputs: {
          StageUrl: {
            Value: {
              "Fn::Join": [
                "",
                [
                  "wss://",
                  { Ref: "Api" },
                  ".execute-api.eu-west-2.",
                  { Ref: "AWS::URLSuffix" },
                  "/",
                  { Ref: "Stage" },
                ],
              ],
            },
          },
        },
      }),
    );

    // When a client connects to it
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      stringOutput(stack, "StageUrl"),
    );

    // Then the connection opens
    assertTrue(socket.isOpen);
  });

  it("applies the properties of the API, its integration and its stage", async () => {
    // Given a template setting what CreateApi, CreateIntegration and
    // CreateStage take for a WebSocket API
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        apiProperties: {
          Description: "Team chat",
          RouteSelectionExpression: "$request.body.type",
        },
        integrationProperties: {
          IntegrationMethod: "POST",
          ConnectionType: "INTERNET",
        },
        stageProperties: {
          StageVariables: { room: "lobby" },
          DefaultRouteSettings: {
            ThrottlingBurstLimit: 1,
            ThrottlingRateLimit: 1,
          },
        },
      }),
    );

    // When the deployed API is read back
    const api = deployedWebSocketApi(simAws, stack);
    const { Items } = await simAws.apiGatewayV2().getApis({ input: {} });

    // Then all of it was applied
    const [view] = Items;
    assertIdentical(view?.Description, "Team chat");
    assertIdentical(view.RouteSelectionExpression, "$request.body.type");
    expect(api.stages.find("dev")?.view().StageVariables).toStrictEqual({
      room: "lobby",
    });
    expect(ignoredReasons(stack)).toStrictEqual([]);

    // And the stage throttles a second client in the same instant
    simAws.clock().freeze();
    await connectToStack(simAws, stack);
    const error = await assertThrowsErrorAsync(async () => {
      await connectToStack(simAws, stack);
    });
    assertStringIncludes(error.message, "refused with status 429");
  });

  it("fails an API with no RouteSelectionExpression", async () => {
    // Given a template leaving out what a WebSocket API requires
    const simAws = simAwsInEuWest2();

    // When it is deployed
    const error = await deployHttpApiFailure(simAws, {
      Resources: {
        Api: {
          Type: "AWS::ApiGatewayV2::Api",
          Properties: { Name: "chat", ProtocolType: "WEBSOCKET" },
        },
      },
    });

    // Then it fails, as CreateApi refuses it
    assertStringIncludes(error.message, "RouteSelectionExpression");
  });

  it("deploys a stage onto an API that a command made", async () => {
    // Given a WebSocket API made by CreateApi
    const simAws = simAwsInEuWest2();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a template declares another stage on it
    const stack = await deployHttpApi(simAws, {
      Resources: {
        Stage: {
          Type: "AWS::ApiGatewayV2::Stage",
          Properties: { ApiId: api.apiId, StageName: "live", AutoDeploy: true },
        },
      },
    });

    // Then the API has both stages
    assertTrue(stack.getResource("Stage")?.deployed);
    expect(api.stages.list().map((stage) => stage.stageName)).toStrictEqual([
      "dev",
      "live",
    ]);
  });

  it("removes the API when the stack is deleted", async () => {
    // Given a deployed WebSocket API
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({ routes: chatRoutes }),
    );
    const { apiId } = deployedWebSocketApi(simAws, stack);

    // When its Resources are torn down
    await stack.teardown();

    // Then the API and every part of it is gone
    assertUndefined(simAws.apiGatewayV2().findWebSocketApi(apiId));

    for (const logicalId of [
      ...Object.keys(chatRoutes),
      "Integration",
      "Stage",
      "Api",
    ]) {
      const resource = stack.getResource(logicalId);
      assertIdentical(resource?.status, "DELETE_COMPLETE", logicalId);
      assertFalse(resource.deletionSkipped);
    }
  });
});
