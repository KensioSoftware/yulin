import {
  CreateApiMappingCommand,
  CreateAuthorizerCommand,
  CreateDomainNameCommand,
  CreateIntegrationCommand,
  type CreateIntegrationCommandInput,
  CreateRouteCommand,
  type CreateRouteCommandInput,
  CreateStageCommand,
  type CreateStageCommandInput,
  DeleteCorsConfigurationCommand,
  UpdateApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import { assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("What a sim WebSocket API refuses", () => {
  /** Send a command to a service holding one WebSocket API. */
  async function refusal(
    send: (service: SimApiGatewayV2, apiId: string) => Promise<unknown>,
  ): Promise<Error> {
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    return await assertThrowsErrorAsync(async () => {
      await send(simAws.apiGatewayV2(), api.apiId);
    });
  }

  it.each<[Partial<CreateIntegrationCommandInput>, string]>([
    [{ IntegrationType: "AWS" }, "IntegrationType 'AWS' is not simulated"],
    [{ IntegrationType: "HTTP" }, "IntegrationType 'HTTP' is not simulated"],
    [{ IntegrationType: "MOCK" }, "IntegrationType 'MOCK' is not simulated"],
    [
      { IntegrationType: "HTTP_PROXY" },
      "IntegrationType 'HTTP_PROXY' is not simulated",
    ],
    [{ IntegrationMethod: "GET" }, "IntegrationMethod 'GET'"],
    [{ ConnectionType: "VPC_LINK" }, "ConnectionType 'VPC_LINK'"],
    [{ PayloadFormatVersion: "2.0" }, "PayloadFormatVersion '2.0'"],
    [
      { RequestTemplates: { "200": "{}" } },
      "RequestTemplates is not simulated",
    ],
  ])("refuses the integration %j", async (changes, message) => {
    // Given an integration AWS takes and this simulation does not
    // When it is created on a WebSocket API
    const error = await refusal(async (service, ApiId) =>
      service.createIntegration(
        new CreateIntegrationCommand({
          ApiId,
          IntegrationType: "AWS_PROXY",
          IntegrationUri: "arn:aws:lambda:us-east-1:111111111111:function:chat",
          ...changes,
        }),
      ),
    );

    // Then the refusal names the option
    expect(error).toBeInstanceOf(SimApiGatewayV2Unsimulated);
    expect(error.message).toContain(message);
  });

  it.each<[Partial<CreateRouteCommandInput>, string]>([
    [{ AuthorizationType: "CUSTOM" }, "AuthorizationType 'CUSTOM'"],
    [{ AuthorizationType: "AWS_IAM" }, "AuthorizationType 'AWS_IAM'"],
    [{ ApiKeyRequired: true }, "ApiKeyRequired is not simulated"],
    [
      { RequestModels: { default: "message" } },
      "RequestModels is not simulated",
    ],
    [
      { RouteResponseSelectionExpression: "$default" },
      "RouteResponseSelectionExpression is not simulated",
    ],
    [{ Target: undefined }, "CreateRoute without a Target"],
  ])("refuses the route %j", async (changes, message) => {
    // Given a route AWS takes and this simulation does not
    // When it is created on a WebSocket API
    const error = await refusal(async (service, ApiId) =>
      service.createRoute(
        new CreateRouteCommand({
          ApiId,
          RouteKey: "sendMessage",
          Target: "integrations/abc",
          ...changes,
        }),
      ),
    );

    // Then the refusal names the option
    expect(error).toBeInstanceOf(SimApiGatewayV2Unsimulated);
    expect(error.message).toContain(message);
  });

  it.each<[Partial<CreateStageCommandInput>, string]>([
    [{ StageName: "$default" }, "has no $default stage"],
    [
      {
        AccessLogSettings: {
          DestinationArn: "arn:aws:logs:us-east-1:111111111111:log-group:chat",
          Format: "$context.requestId",
        },
      },
      "AccessLogSettings on a WebSocket API is not simulated",
    ],
  ])("refuses the stage %j", async (changes, message) => {
    // Given a stage a WebSocket API cannot have here
    // When it is created
    const error = await refusal(async (service, ApiId) =>
      service.createStage(
        new CreateStageCommand({
          ApiId,
          StageName: "live",
          AutoDeploy: true,
          ...changes,
        }),
      ),
    );

    // Then the refusal says why
    expect(error).toBeInstanceOf(SimApiGatewayV2BadRequest);
    expect(error.message).toContain(message);
  });

  it("refuses a route key starting with a dollar", async () => {
    // Given a key using the prefix AWS reserves
    // When it is routed
    const error = await refusal(async (service, ApiId) =>
      service.createRoute(new CreateRouteCommand({ ApiId, RouteKey: "$join" })),
    );

    // Then the refusal names the three predefined keys
    expect(error.message).toContain("$connect, $disconnect, $default");
  });

  it("refuses an authorizer and a CORS configuration", async () => {
    // Given an authorizer, and the two ways to reach a CORS configuration
    const authorizer = await refusal(async (service, ApiId) =>
      service.createAuthorizer(
        new CreateAuthorizerCommand({
          ApiId,
          Name: "token",
          AuthorizerType: "REQUEST",
          AuthorizerUri: "arn:aws:lambda:us-east-1:111111111111:function:chat",
          AuthorizerPayloadFormatVersion: "2.0",
          IdentitySource: ["$request.header.Authorization"],
        }),
      ),
    );
    const updated = await refusal(async (service, ApiId) =>
      service.updateApi(new UpdateApiCommand({ ApiId, CorsConfiguration: {} })),
    );
    const deleted = await refusal(async (service, ApiId) =>
      service.deleteCorsConfiguration(
        new DeleteCorsConfigurationCommand({ ApiId }),
      ),
    );

    // Then each is refused by name
    expect(authorizer.message).toContain(
      "an authorizer on a WebSocket API is not simulated",
    );
    expect(updated.message).toContain("CorsConfiguration is for HTTP APIs");
    expect(deleted.message).toContain("a CORS configuration on a WebSocket");
  });

  it("refuses to map a WebSocket API to a custom domain name", async () => {
    // Given a custom domain name beside a WebSocket API
    // When the API is mapped to it
    const error = await refusal(async (service, ApiId) => {
      await service.createDomainName(
        new CreateDomainNameCommand({
          DomainName: "chat.example.com",
          DomainNameConfigurations: [
            {
              CertificateArn:
                "arn:aws:acm:us-east-1:111111111111:certificate/abc",
            },
          ],
        }),
      );
      await service.createApiMapping(
        new CreateApiMappingCommand({
          ApiId,
          DomainName: "chat.example.com",
          Stage: "dev",
        }),
      );
    });

    // Then the refusal says what it would have mapped
    expect(error).toBeInstanceOf(SimApiGatewayV2Unsimulated);
    expect(error.message).toContain("mapping one to a custom domain name");
  });
});
