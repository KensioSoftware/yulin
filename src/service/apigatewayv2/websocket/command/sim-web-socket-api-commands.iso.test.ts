import {
  CreateApiCommand,
  type CreateApiCommandInput,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
  DeleteApiCommand,
  DeleteIntegrationCommand,
  DeleteRouteCommand,
  DeleteStageCommand,
  GetApiCommand,
  GetApisCommand,
  GetIntegrationsCommand,
  GetRoutesCommand,
  GetStagesCommand,
  UpdateApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  assertIdentical,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Conflict,
  SimApiGatewayV2NotFound,
} from "../../error/sim-api-gateway-v2.error.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Sim API Gateway v2 commands on a WebSocket API", () => {
  const createInput: CreateApiCommandInput = {
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  };
  const functionUri =
    "arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/" +
    "arn:aws:lambda:us-east-1:111111111111:function:chat/invocations";

  it("creates an API on a wss endpoint", async () => {
    // Given a simulated AWS in one region
    const simAws = new SimAws({ defaultRegionName: "eu-west-2" });

    // When a WebSocket API is created
    const created = await simAws
      .apiGatewayV2()
      .createApi(new CreateApiCommand({ ...createInput, Description: "Chat" }));

    // Then its endpoint and expression are reported, here and when read back
    assertIdentical(
      created.ApiEndpoint,
      `wss://${created.ApiId}.execute-api.eu-west-2.amazonaws.com`,
    );
    const { $metadata: _, ...view } = await simAws
      .apiGatewayV2()
      .getApi(new GetApiCommand({ ApiId: created.ApiId }));
    expect(view).toStrictEqual({
      ApiId: created.ApiId,
      ApiEndpoint: created.ApiEndpoint,
      Name: "chat",
      ProtocolType: "WEBSOCKET",
      CreatedDate: created.CreatedDate,
      DisableExecuteApiEndpoint: false,
      Description: "Chat",
      RouteSelectionExpression: "$request.body.action",
    });
  });

  it("lists HTTP and WebSocket APIs together", async () => {
    // Given one API of each protocol
    const simAws = new SimAws();
    await simAws.apiGatewayV2().createApi(new CreateApiCommand(createInput));
    await simAws
      .apiGatewayV2()
      .createApi(new CreateApiCommand({ Name: "web", ProtocolType: "HTTP" }));

    // When the APIs are listed
    const { Items } = await simAws
      .apiGatewayV2()
      .getApis(new GetApisCommand({}));

    // Then both are there
    expect(Items.map((api) => api.ProtocolType)).toStrictEqual([
      "WEBSOCKET",
      "HTTP",
    ]);
  });

  it("updates an API and then deletes it", async () => {
    // Given a WebSocket API
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When its name and expression are changed separately
    await simAws
      .apiGatewayV2()
      .updateApi(new UpdateApiCommand({ ApiId: api.apiId, Name: "rooms" }));
    const updated = await simAws.apiGatewayV2().updateApi(
      new UpdateApiCommand({
        ApiId: api.apiId,
        RouteSelectionExpression: "$request.body.type",
      }),
    );

    // Then each change keeps what it left out
    assertIdentical(updated.Name, "rooms");
    assertIdentical(updated.RouteSelectionExpression, "$request.body.type");

    // When it is deleted, then it is gone
    await simAws
      .apiGatewayV2()
      .deleteApi(new DeleteApiCommand({ ApiId: api.apiId }));
    assertUndefined(simAws.apiGatewayV2().findWebSocketApi(api.apiId));
  });

  it("holds integrations, routes and stages", async () => {
    // Given a WebSocket API
    const simAws = new SimAws();
    const service = simAws.apiGatewayV2();
    const { ApiId } = await service.createApi(
      new CreateApiCommand(createInput),
    );

    // When it is given one of each, as CDK writes the integration
    const { IntegrationId } = await service.createIntegration(
      new CreateIntegrationCommand({
        ApiId,
        IntegrationType: "AWS_PROXY",
        IntegrationMethod: "POST",
        IntegrationUri: functionUri,
      }),
    );
    const { RouteId } = await service.createRoute(
      new CreateRouteCommand({
        ApiId,
        RouteKey: "$connect",
        AuthorizationType: "NONE",
        Target: `integrations/${IntegrationId}`,
      }),
    );
    await service.createStage(
      new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
    );

    // Then each reads back
    const integrations = await service.getIntegrations(
      new GetIntegrationsCommand({ ApiId }),
    );
    const routes = await service.getRoutes(new GetRoutesCommand({ ApiId }));
    const stages = await service.getStages(new GetStagesCommand({ ApiId }));
    expect(integrations.Items).toStrictEqual([
      {
        IntegrationId,
        IntegrationType: "AWS_PROXY",
        IntegrationMethod: "POST",
        IntegrationUri: functionUri,
        PayloadFormatVersion: "1.0",
      },
    ]);
    expect(routes.Items).toStrictEqual([
      {
        RouteId,
        RouteKey: "$connect",
        Target: `integrations/${IntegrationId}`,
        AuthorizationType: "NONE",
      },
    ]);
    expect(stages.Items.map((stage) => stage.StageName)).toStrictEqual(["dev"]);
  });

  it("deletes a route before the integration behind it", async () => {
    // Given an API whose one route targets its one integration
    const simAws = new SimAws();
    const service = simAws.apiGatewayV2();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const ApiId = api.apiId;
    const RouteId = api.routes.list()[0]?.routeId;
    const IntegrationId = api.integrations.list()[0]?.integrationId;
    const deleteIntegration = new DeleteIntegrationCommand({
      ApiId,
      IntegrationId,
    });

    // When the integration is deleted first, then it is refused
    await expect(service.deleteIntegration(deleteIntegration)).rejects.toThrow(
      /while it is the target of \$default/,
    );

    // When the route goes first, then everything can be deleted
    await service.deleteRoute(new DeleteRouteCommand({ ApiId, RouteId }));
    await service.deleteIntegration(deleteIntegration);
    await service.deleteStage(
      new DeleteStageCommand({ ApiId, StageName: "dev" }),
    );
    expect(api.routes.list()).toStrictEqual([]);
    expect(api.integrations.list()).toStrictEqual([]);
    expect(api.stages.list()).toStrictEqual([]);

    // And a route already deleted is not found
    await expect(
      service.deleteRoute(new DeleteRouteCommand({ ApiId, RouteId })),
    ).rejects.toThrow(SimApiGatewayV2NotFound);
  });

  it("refuses a second route with the same key", async () => {
    // Given an API routing $default
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When $default is routed again
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.apiGatewayV2().createRoute(
        new CreateRouteCommand({
          ApiId: api.apiId,
          RouteKey: "$default",
          Target: "integrations/abc",
        }),
      );
    });

    // Then it conflicts
    expect(error).toBeInstanceOf(SimApiGatewayV2Conflict);
  });

  it.each([
    [{ RouteSelectionExpression: undefined }, "RouteSelectionExpression"],
    [{ CorsConfiguration: {} }, "CorsConfiguration is for HTTP APIs"],
    [
      { ApiKeySelectionExpression: "$request.header.x-api-key" },
      "ApiKeySelectionExpression is not simulated",
    ],
  ])("refuses to create an API with %j", async (changes, message) => {
    // Given an input a WebSocket API cannot be made from here
    const input = { ...createInput, ...changes };

    // When the API is created
    const error = await assertThrowsErrorAsync(async () => {
      await new SimAws().apiGatewayV2().createApi(new CreateApiCommand(input));
    });

    // Then the refusal names the option
    expect(error).toBeInstanceOf(SimApiGatewayV2BadRequest);
    expect(error.message).toContain(message);
  });
});
