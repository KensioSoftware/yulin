import {
  ApiGatewayV2Client,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateRouteResponseCommand,
  type CreateRouteResponseCommandInput,
  DeleteRouteResponseCommand,
  GetIntegrationsCommand,
  GetRouteResponsesCommand,
  GetRoutesCommand,
} from "@aws-sdk/client-apigatewayv2";
import { assertNonNullable } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simWebSocketRouteResponseFactory } from "../route/response/sim-web-socket-route-response.factory.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Route response commands of a sim WebSocket API", () => {
  it("creates, lists and deletes a route response through the SDK", async () => {
    // Given an SDK client and a route on a WebSocket API
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({
      region: simAws.defaultRegionName,
    });
    simSdk.intercept(client);
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const route = { ApiId: api.apiId, RouteId: api.routes.list()[0]?.routeId };

    // When the route is given a route response
    const { $metadata: _, ...created } = await client.send(
      new CreateRouteResponseCommand({
        ...route,
        RouteResponseKey: "$default",
      }),
    );

    // Then the route lists it
    expect(created).toStrictEqual({
      RouteResponseId: expect.stringMatching(/^[a-z0-9]+$/) as string,
      RouteResponseKey: "$default",
    });
    const listed = await client.send(new GetRouteResponsesCommand(route));
    expect(listed.Items).toStrictEqual([created]);

    // And it can be deleted once
    const deletion = new DeleteRouteResponseCommand({
      ...route,
      RouteResponseId: created.RouteResponseId,
    });
    await client.send(deletion);
    const remaining = await client.send(new GetRouteResponsesCommand(route));
    expect(remaining.Items).toStrictEqual([]);
    await expect(client.send(deletion)).rejects.toMatchObject({
      name: "NotFoundException",
    });
  });

  it("reports what a two-way route and a mock were created with", async () => {
    // Given a WebSocket API
    const simAws = new SimAws();
    const service = simAws.apiGatewayV2();
    const { apiId: ApiId } = await simWebSocketApiLambdaProxyFactory.make(
      {},
      simAws,
    );

    // When a route selecting a response is created onto a mock integration
    const { IntegrationId } = await service.createIntegration(
      new CreateIntegrationCommand({ ApiId, IntegrationType: "MOCK" }),
    );
    await service.createRoute(
      new CreateRouteCommand({
        ApiId,
        RouteKey: "ping",
        Target: `integrations/${IntegrationId}`,
        RouteResponseSelectionExpression: "$default",
      }),
    );

    // Then both are read back, and the mock has no address
    const routes = await service.getRoutes(new GetRoutesCommand({ ApiId }));
    expect(routes.Items).toContainEqual(
      expect.objectContaining({
        RouteKey: "ping",
        RouteResponseSelectionExpression: "$default",
      }),
    );
    const integrations = await service.getIntegrations(
      new GetIntegrationsCommand({ ApiId }),
    );
    const mock = integrations.Items.find(
      (one) => one.IntegrationType === "MOCK",
    );
    assertNonNullable(mock);
    expect(mock).not.toHaveProperty("IntegrationUri");
  });

  it.each<[string, Partial<CreateRouteResponseCommandInput>, string, string]>([
    [
      "a key that is not $default",
      { RouteResponseKey: "ok" },
      "BadRequestException",
      "takes $default only",
    ],
    [
      "a second response",
      { RouteResponseKey: "$default" },
      "ConflictException",
      "already has a route response",
    ],
    [
      "a route that is not there",
      { RouteId: "missing" },
      "NotFoundException",
      "No route with id missing",
    ],
    [
      "a response model",
      { ResponseModels: { $default: "reply" } },
      "BadRequestException",
      "ResponseModels is not simulated",
    ],
  ])("refuses %s", async (_name, changes, name, message) => {
    // Given a route that already has a route response
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    await simWebSocketRouteResponseFactory.make({}, { simAws, api });

    // When another is asked for
    const creating = simAws.apiGatewayV2().createRouteResponse(
      new CreateRouteResponseCommand({
        ApiId: api.apiId,
        RouteId: api.routes.list()[0]?.routeId,
        RouteResponseKey: "$default",
        ...changes,
      }),
    );

    // Then it is refused, and the message says why
    await expect(creating).rejects.toMatchObject({
      name,
      message: expect.stringContaining(message) as string,
    });
  });

  it("refuses a route response on an HTTP API", async () => {
    // Given an HTTP API
    const service = new SimAws().apiGatewayV2();
    const { ApiId } = await service.createApi({
      input: { Name: "orders", ProtocolType: "HTTP" },
    });

    // When a route response is asked for on one of its routes
    const creating = service.createRouteResponse(
      new CreateRouteResponseCommand({
        ApiId,
        RouteId: "abc",
        RouteResponseKey: "$default",
      }),
    );

    // Then the refusal says which APIs have them
    await expect(creating).rejects.toThrow(/only a WebSocket API route/);
  });

  it("refuses another route response selection expression", async () => {
    // Given a WebSocket API
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a route selects its response by status
    const creating = simAws.apiGatewayV2().createRoute(
      new CreateRouteCommand({
        ApiId: api.apiId,
        RouteKey: "ping",
        Target: "integrations/abc",
        RouteResponseSelectionExpression: "$integration.response.statuscode",
      }),
    );

    // Then the refusal names the one expression there is
    await expect(creating).rejects.toThrow(/the only expression is \$default/);
  });
});
