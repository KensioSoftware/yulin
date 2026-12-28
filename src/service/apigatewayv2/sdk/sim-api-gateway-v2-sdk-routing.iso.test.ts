import {
  ApiGatewayV2Client,
  CreateApiCommand,
  CreateApiMappingCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateDomainNameCommand,
  CreateStageCommand,
  CreateVpcLinkCommand,
  DeleteApiCommand,
  DeleteApiMappingCommand,
  DeleteAuthorizerCommand,
  DeleteCorsConfigurationCommand,
  DeleteDomainNameCommand,
  DeleteIntegrationCommand,
  DeleteRouteCommand,
  DeleteStageCommand,
  GetApiCommand,
  GetApisCommand,
  GetApiMappingCommand,
  GetApiMappingsCommand,
  GetAuthorizersCommand,
  GetDomainNameCommand,
  GetDomainNamesCommand,
  GetIntegrationsCommand,
  GetRoutesCommand,
  GetStagesCommand,
  ImportApiCommand,
  UpdateApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import { assertIdentical, assertUndefined } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimSdk } from "../../../sdk/index.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiOpenApiDocumentFactory } from "../openapi/sim-http-api-openapi-document.factory.js";
import { simHttpApiOpenApiIntegrationFactory } from "../openapi/sim-http-api-openapi-integration.factory.js";

const functionArn = "arn:aws:lambda:eu-west-2:111111111111:function:orders";

describe("Intercepting an ApiGatewayV2 SDK client", () => {
  it("routes every simulated Command to simulated API Gateway v2", async () => {
    // Given a real SDK client intercepted into a simulated AWS
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({ region: "eu-west-2" });
    simSdk.intercept(client);

    // When a whole API is built through the client
    const created = await client.send(
      new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
    );
    const apiId = created.ApiId ?? "";
    const integration = await client.send(
      new CreateIntegrationCommand({
        ApiId: apiId,
        IntegrationType: "AWS_PROXY",
        IntegrationUri: functionArn,
        PayloadFormatVersion: "2.0",
      }),
    );
    const authorizer = await client.send(
      new CreateAuthorizerCommand({
        ApiId: apiId,
        Name: "pool-authorizer",
        AuthorizerType: "JWT",
        IdentitySource: ["$request.header.Authorization"],
        JwtConfiguration: {
          Issuer:
            "https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_abc123",
          Audience: ["client-1"],
        },
      }),
    );
    await client.send(
      new CreateRouteCommand({
        ApiId: apiId,
        RouteKey: "$default",
        Target: `integrations/${integration.IntegrationId ?? ""}`,
        AuthorizationType: "JWT",
        AuthorizerId: authorizer.AuthorizerId,
      }),
    );
    await client.send(
      new CreateStageCommand({
        ApiId: apiId,
        StageName: "$default",
        AutoDeploy: true,
      }),
    );

    // Then the simulation answered, in the Region the client is configured for
    assertIdentical(
      created.ApiEndpoint,
      `https://${apiId}.execute-api.eu-west-2.amazonaws.com`,
    );

    // And reading it back through the client finds what was built
    const fetched = await client.send(new GetApiCommand({ ApiId: apiId }));
    assertIdentical(fetched.Name, "orders");
    const apis = await client.send(new GetApisCommand({}));
    expect(apis.Items?.map((api) => api.ApiId)).toStrictEqual([apiId]);
    const integrations = await client.send(
      new GetIntegrationsCommand({ ApiId: apiId }),
    );
    assertIdentical(integrations.Items?.length, 1);
    const routes = await client.send(new GetRoutesCommand({ ApiId: apiId }));
    assertIdentical(routes.Items?.[0]?.RouteKey, "$default");
    const authorizers = await client.send(
      new GetAuthorizersCommand({ ApiId: apiId }),
    );
    assertIdentical(authorizers.Items?.[0]?.Name, "pool-authorizer");
    const stages = await client.send(new GetStagesCommand({ ApiId: apiId }));
    assertIdentical(stages.Items?.[0]?.StageName, "$default");

    // And deleting through the client takes things away again, routes before
    // the integration they target
    await client.send(
      new DeleteRouteCommand({
        ApiId: apiId,
        RouteId: routes.Items[0].RouteId,
      }),
    );
    await client.send(
      new DeleteIntegrationCommand({
        ApiId: apiId,
        IntegrationId: integration.IntegrationId,
      }),
    );
    await client.send(
      new DeleteStageCommand({ ApiId: apiId, StageName: "$default" }),
    );
    await client.send(
      new DeleteAuthorizerCommand({
        ApiId: apiId,
        AuthorizerId: authorizer.AuthorizerId,
      }),
    );
    const emptied = await client.send(new GetRoutesCommand({ ApiId: apiId }));
    expect(emptied.Items).toStrictEqual([]);

    await client.send(new DeleteApiCommand({ ApiId: apiId }));
    const remaining = await client.send(new GetApisCommand({}));
    expect(remaining.Items).toStrictEqual([]);
  });

  it("routes the custom domain name and API mapping Commands", async () => {
    // Given a real SDK client intercepted into a simulated AWS, with an API
    // to map
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({ region: "eu-west-2" });
    simSdk.intercept(client);
    const created = await client.send(
      new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
    );
    await client.send(
      new CreateStageCommand({
        ApiId: created.ApiId,
        StageName: "$default",
        AutoDeploy: true,
      }),
    );

    // When a domain name and a mapping are built through the client
    const domain = await client.send(
      new CreateDomainNameCommand({ DomainName: "api.example.test" }),
    );
    const mapping = await client.send(
      new CreateApiMappingCommand({
        DomainName: "api.example.test",
        ApiId: created.ApiId,
        Stage: "$default",
        ApiMappingKey: "orders",
      }),
    );

    // Then the simulation answered, and reading them back finds what was
    // built
    assertIdentical(domain.DomainName, "api.example.test");
    const domains = await client.send(new GetDomainNamesCommand({}));
    expect(domains.Items?.map((one) => one.DomainName)).toStrictEqual([
      "api.example.test",
    ]);
    const fetchedDomain = await client.send(
      new GetDomainNameCommand({ DomainName: "api.example.test" }),
    );
    assertIdentical(
      fetchedDomain.ApiMappingSelectionExpression,
      "$request.basepath",
    );
    const fetchedMapping = await client.send(
      new GetApiMappingCommand({
        DomainName: "api.example.test",
        ApiMappingId: mapping.ApiMappingId,
      }),
    );
    assertIdentical(fetchedMapping.ApiMappingKey, "orders");

    // And deleting through the client takes them away again
    await client.send(
      new DeleteApiMappingCommand({
        DomainName: "api.example.test",
        ApiMappingId: mapping.ApiMappingId,
      }),
    );
    const mappings = await client.send(
      new GetApiMappingsCommand({ DomainName: "api.example.test" }),
    );
    expect(mappings.Items).toStrictEqual([]);

    await client.send(
      new DeleteDomainNameCommand({ DomainName: "api.example.test" }),
    );
    const remaining = await client.send(new GetDomainNamesCommand({}));
    expect(remaining.Items).toStrictEqual([]);
  });

  it("routes an ImportApi Command through the client", async () => {
    // Given a real SDK client intercepted into a simulated AWS
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({ region: "eu-west-2" });
    simSdk.intercept(client);

    // When an OpenAPI document is imported through it
    const integration = simHttpApiOpenApiIntegrationFactory.make({
      functionArn,
      regionName: "eu-west-2",
    });
    const body = JSON.stringify(
      simHttpApiOpenApiDocumentFactory.make({
        paths: {
          "/orders": {
            get: { "x-amazon-apigateway-integration": integration },
          },
        },
      }),
    );
    const imported = await client.send(new ImportApiCommand({ Body: body }));

    // Then the simulation answered, with the route the document declared
    assertIdentical(imported.Name, "orders");
    const routes = await client.send(
      new GetRoutesCommand({ ApiId: imported.ApiId }),
    );
    assertIdentical(routes.Items?.[0]?.RouteKey, "GET /orders");
  });

  it("routes the Commands that change an API", async () => {
    // Given a real SDK client intercepted into a simulated AWS, with an API
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({ region: "eu-west-2" });
    simSdk.intercept(client);
    const { ApiId } = await client.send(
      new CreateApiCommand({ Name: "orders", ProtocolType: "HTTP" }),
    );

    // When a CORS configuration is added through it and taken away again
    const updated = await client.send(
      new UpdateApiCommand({
        ApiId,
        CorsConfiguration: { AllowOrigins: ["*"] },
      }),
    );
    await client.send(new DeleteCorsConfigurationCommand({ ApiId }));

    // Then the simulation answered each of them
    expect(updated.CorsConfiguration).toStrictEqual({ AllowOrigins: ["*"] });
    const fetched = await client.send(new GetApiCommand({ ApiId }));
    assertUndefined(fetched.CorsConfiguration);
  });

  it("says which Commands it supports when sent one it does not", async () => {
    // Given a real SDK client intercepted into a simulated AWS
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayV2Client({ region: "eu-west-2" });
    simSdk.intercept(client);

    // When an unsimulated Command is sent
    // Then it fails with what is supported rather than reaching the network
    await expect(
      client.send(new CreateVpcLinkCommand({ Name: "x", SubnetIds: [] })),
    ).rejects.toThrow(/does not support SDK Command CreateVpcLinkCommand/);
  });
});
