import {
  CreateAuthorizerCommand,
  type CreateAuthorizerCommandInput,
  CreateRouteCommand,
  type CreateRouteCommandInput,
  DeleteAuthorizerCommand,
  GetAuthorizersCommand,
  GetRoutesCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  assertArrayLength,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import { simWebSocketAuthorizerFactory } from "../authorizer/sim-web-socket-authorizer.factory.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Creating an authorizer on a sim WebSocket API", () => {
  interface Chat {
    readonly simAws: SimAws;
    readonly service: SimApiGatewayV2;
    readonly api: SimWebSocketApi;
  }

  const authorizerUri = "arn:aws:lambda:us-east-1:111111111111:function:auth";

  async function chat(): Promise<Chat> {
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    return { simAws, api, service: simAws.apiGatewayV2() };
  }

  async function createAuthorizer(
    { service, api }: Chat,
    changes: Partial<CreateAuthorizerCommandInput>,
  ): Promise<unknown> {
    return await service.createAuthorizer(
      new CreateAuthorizerCommand({
        ApiId: api.apiId,
        Name: "token",
        AuthorizerType: "REQUEST",
        AuthorizerUri: authorizerUri,
        IdentitySource: ["route.request.querystring.token"],
        ...changes,
      }),
    );
  }

  async function createRoute(
    { service, api }: Chat,
    changes: Partial<CreateRouteCommandInput>,
  ): Promise<unknown> {
    const [integration] = api.integrations.list();

    return await service.createRoute(
      new CreateRouteCommand({
        ApiId: api.apiId,
        RouteKey: "$connect",
        Target: `integrations/${integration?.integrationId ?? ""}`,
        ...changes,
      }),
    );
  }

  it("lists and deletes an authorizer", async () => {
    // Given an authorizer created with what CDK sends, and no more
    const served = await chat();
    const { service, api } = served;
    const ApiId = api.apiId;
    await createAuthorizer(served, {});

    // When the API's authorizers are listed
    const { Items } = await service.getAuthorizers(
      new GetAuthorizersCommand({ ApiId }),
    );

    // Then its view has no HTTP API option
    expect(Items).toStrictEqual([
      {
        AuthorizerId: expect.any(String) as string,
        Name: "token",
        AuthorizerType: "REQUEST",
        AuthorizerUri: authorizerUri,
        IdentitySource: ["route.request.querystring.token"],
      },
    ]);

    // And it can be deleted
    await service.deleteAuthorizer(
      new DeleteAuthorizerCommand({
        ApiId,
        AuthorizerId: Items[0]?.AuthorizerId,
      }),
    );
    expect(api.authorizers.list()).toStrictEqual([]);
  });

  it("takes the HTTP API options at the values that ask for nothing", async () => {
    // Given a WebSocket API
    const served = await chat();

    // When an authorizer states no caching and no simple responses
    await createAuthorizer(served, {
      AuthorizerResultTtlInSeconds: 0,
      EnableSimpleResponses: false,
    });

    // Then it is created
    assertArrayLength(served.api.authorizers.list(), 1);
  });

  it("asks about a client that no identity source describes", async () => {
    // Given an authorizer created with no identity source
    const served = await chat();
    await createAuthorizer(served, { IdentitySource: undefined });

    // When it is read back, then it lists none
    expect(served.api.authorizers.list()[0]?.view()).toMatchObject({
      IdentitySource: [],
    });
  });

  it.each<[Partial<CreateAuthorizerCommandInput>, string]>([
    [
      { AuthorizerPayloadFormatVersion: "2.0" },
      "AuthorizerPayloadFormatVersion is not simulated on a WebSocket API",
    ],
    [
      { AuthorizerResultTtlInSeconds: 300 },
      "AuthorizerResultTtlInSeconds is not simulated on a WebSocket API",
    ],
    [
      { EnableSimpleResponses: true },
      "EnableSimpleResponses is not simulated on a WebSocket API",
    ],
    [
      { JwtConfiguration: { Audience: ["chat"] } },
      "JwtConfiguration is not simulated on a WebSocket API",
    ],
    [
      { AuthorizerCredentialsArn: "arn:aws:iam::111111111111:role/Invoker" },
      "AuthorizerCredentialsArn is not simulated",
    ],
    [
      { IdentitySource: ["$request.header.Authorization"] },
      "IdentitySource '$request.header.Authorization' is not simulated",
    ],
    [
      { IdentitySource: ["context.identity.sourceIp"] },
      "IdentitySource 'context.identity.sourceIp' is not simulated",
    ],
  ])("refuses the authorizer %j as unsimulated", async (changes, message) => {
    // Given a WebSocket API
    const served = await chat();

    // When that authorizer is created
    const error = await assertThrowsErrorAsync(async () =>
      createAuthorizer(served, changes),
    );

    // Then the refusal names the option
    expect(error).toBeInstanceOf(SimApiGatewayV2Unsimulated);
    assertStringIncludes(error.message, message);
    expect(served.api.authorizers.list()).toStrictEqual([]);
  });

  it("refuses a JWT authorizer as AWS does", async () => {
    // Given a WebSocket API
    const served = await chat();

    // When a JWT authorizer is created
    const error = await assertThrowsErrorAsync(async () =>
      createAuthorizer(served, { AuthorizerType: "JWT" }),
    );

    // Then the message is the one AWS answers
    expect(error).toBeInstanceOf(SimApiGatewayV2BadRequest);
    assertIdentical(
      error.message,
      "Invalid authorizer type. Only REQUEST authorizer type is supported " +
        "on WEBSOCKET protocol Apis.",
    );
  });

  it.each(["sendMessage", "$default", "$disconnect"])(
    "refuses authorization on the %s route",
    async (RouteKey) => {
      // Given an API with an authorizer
      const served = await chat();
      const { AuthorizerId } = await simWebSocketAuthorizerFactory.make(
        {},
        served,
      );

      // When the route is created behind the authorizer, and behind IAM
      const errors = [
        await assertThrowsErrorAsync(async () =>
          createRoute(served, {
            RouteKey,
            AuthorizationType: "CUSTOM",
            AuthorizerId,
          }),
        ),
        await assertThrowsErrorAsync(async () =>
          createRoute(served, { RouteKey, AuthorizationType: "AWS_IAM" }),
        ),
      ];

      // Then both are refused with AWS's message
      for (const error of errors) {
        expect(error).toBeInstanceOf(SimApiGatewayV2BadRequest);
        assertIdentical(
          error.message,
          "Currently, authorization is restricted to the $connect route only",
        );
      }
    },
  );

  it.each<[Partial<CreateRouteCommandInput>, string]>([
    [{ AuthorizationType: "JWT" }, "JWT authorization type is restricted"],
    [
      { AuthorizationType: "OTHER" as "NONE" },
      "AuthorizationType 'OTHER' is not one a WebSocket API has",
    ],
    [{ AuthorizationType: "CUSTOM" }, "AuthorizerId"],
    [{ AuthorizationType: "CUSTOM", AuthorizerId: "missing" }, "missing"],
    [
      { AuthorizationType: "AWS_IAM", AuthorizerId: "unused" },
      "the authorizer would never be invoked",
    ],
  ])("refuses the $connect route %j", async (changes, message) => {
    // Given a WebSocket API with no authorizer
    const served = await chat();

    // When that route is created
    const error = await assertThrowsErrorAsync(async () =>
      createRoute(served, changes),
    );

    // Then the refusal says why, and there is no $connect route
    assertStringIncludes(error.message, message);
    expect(served.api.routes.findByKey("$connect")).toBeUndefined();
  });

  it("reports the authorization of a $connect route", async () => {
    // Given a $connect route behind an authorizer
    const served = await chat();
    const { AuthorizerId } = await simWebSocketAuthorizerFactory.make(
      {},
      served,
    );
    await createRoute(served, { AuthorizationType: "CUSTOM", AuthorizerId });

    // When the routes are listed
    const { Items } = await served.service.getRoutes(
      new GetRoutesCommand({ ApiId: served.api.apiId }),
    );

    // Then the route names its authorizer
    expect(Items).toContainEqual(
      expect.objectContaining({
        RouteKey: "$connect",
        AuthorizationType: "CUSTOM",
        AuthorizerId,
      }),
    );
  });
});
