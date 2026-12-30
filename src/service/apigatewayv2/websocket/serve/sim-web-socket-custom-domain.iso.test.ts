import { PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import {
  CreateApiMappingCommand,
  DeleteStageCommand,
  UpdateApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertResponseStatus,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { managementClient } from "../../../../../test/apigatewayv2/web-socket-management.js";
import { signAwsRequest } from "../../../../../test/sigv4/sign-aws-request.js";
import { executionRoleArn } from "../../../../../test/lambda/execution-role.js";
import { SimSdk } from "../../../../sdk/sim-sdk.js";
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAwsWebSocketRefused } from "../../../../serve/http/web-socket/sim-aws-web-socket.error.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeSimLambdaOutboundHttp } from "../../../lambda/function/outbound/sim-lambda-outbound-http.factory.js";
import { simHttpApiLambdaProxyFactory } from "../../api/sim-http-api-lambda-proxy.factory.js";
import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";
import { simWebSocketApiMappingFactory } from "../sim-web-socket-api-mapping.factory.js";
import type { SimWebSocketEvent } from "./sim-web-socket-event.type.js";

describe("Serving a sim WebSocket API on a custom domain name", () => {
  interface Chat {
    readonly simAws: SimAws;
    readonly api: SimWebSocketApi;
    readonly events: SimWebSocketEvent[];
  }

  /** An API that records the events of its connections. */
  async function chat(): Promise<Chat> {
    const simAws = new SimAws();
    const events: SimWebSocketEvent[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$connect", "$default", "$disconnect"],
        handler: (event) => {
          events.push(event);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    return { simAws, api, events };
  }

  async function refusedStatus(simAws: SimAws, url: string): Promise<number> {
    const error = await assertThrowsErrorAsync(async () => {
      await new SimAwsHttp({ simAws }).connectWebSocket(url);
    });
    assertInstanceOf(error, SimAwsWebSocketRefused);

    return error.statusCode;
  }

  it.each([
    ["the root of the domain", "", ""],
    ["a base path", "chat", "/chat"],
  ])("connects a client at %s", async (_name, apiMappingKey, path) => {
    // Given an API mapped to a custom domain name
    const { simAws, api, events } = await chat();
    const { domainName } = await simWebSocketApiMappingFactory.make(
      { apiMappingKey },
      { simAws, api },
    );

    // When a client connects there, sends a message and leaves
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `wss://${domainName}${path}`,
    );
    await socket.send("hello");
    await socket.close();

    // Then every event names the domain and the mapped stage
    expect(
      events.map(({ requestContext }) => ({
        routeKey: requestContext.routeKey,
        domainName: requestContext.domainName,
        stage: requestContext.stage,
      })),
    ).toStrictEqual(
      ["$connect", "$default", "$disconnect"].map((routeKey) => ({
        routeKey,
        domainName,
        stage: "dev",
      })),
    );

    // And the events with headers carry it as their host
    expect(events[0]).toMatchObject({ headers: { Host: domainName } });
  });

  it("serves the domain once the generated endpoint is disabled", async () => {
    // Given a mapped API that has turned its generated endpoint off
    const { simAws, api } = await chat();
    const { domainName } = await simWebSocketApiMappingFactory.make(
      {},
      { simAws, api },
    );
    await simAws.apiGatewayV2().updateApi(
      new UpdateApiCommand({
        ApiId: api.apiId,
        DisableExecuteApiEndpoint: true,
      }),
    );

    // When a client connects to each
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `wss://${domainName}`,
    );

    // Then only the domain accepts it
    assertTrue(socket.isOpen);
    assertIdentical(await refusedStatus(simAws, `${api.apiEndpoint}/dev`), 403);
  });

  it("refuses a path no mapping serves", async () => {
    // Given an API mapped to one base path
    const { simAws, api } = await chat();
    const { domainName } = await simWebSocketApiMappingFactory.make(
      { apiMappingKey: "chat" },
      { simAws, api },
    );

    // When clients connect beside it and below it
    // Then neither reaches a stage
    assertIdentical(await refusedStatus(simAws, `wss://${domainName}`), 403);
    assertIdentical(
      await refusedStatus(simAws, `wss://${domainName}/chat/dev`),
      403,
    );

    // And nor does the mapping once its stage is gone
    await simAws
      .apiGatewayV2()
      .deleteStage(
        new DeleteStageCommand({ ApiId: api.apiId, StageName: "dev" }),
      );
    assertIdentical(
      await refusedStatus(simAws, `wss://${domainName}/chat`),
      403,
    );
  });

  it.each([
    ["the root of the domain", "", ""],
    ["a base path", "chat", "/chat"],
  ])("manages connections at %s", async (_name, apiMappingKey, path) => {
    // Given a client connected through a custom domain name
    const { simAws, api } = await chat();
    const { domainName } = await simWebSocketApiMappingFactory.make(
      { apiMappingKey },
      { simAws, api },
    );
    const endpoint = `https://${domainName}${path}`;
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `wss://${domainName}${path}`,
    );
    const connectionPath = `@connections/${encodeURIComponent(socket.connectionId)}`;

    // When a message is posted through an SDK client with that endpoint
    using simSdk = new SimSdk({ simAws });
    await managementClient(simSdk, endpoint).send(
      new PostToConnectionCommand({
        ConnectionId: socket.connectionId,
        Data: "intercepted",
      }),
    );

    // And through one bundled into a function allowed to post
    const { request } = await signAwsRequest({
      url: `${endpoint}/${connectionPath}`,
      credentials: { accessKeyId: "bundled", secretAccessKey: "bundled" },
      method: "POST",
      service: "execute-api",
      region: "us-east-1",
      signingDate: simAws.now(),
      body: "bundled",
    });
    const roleArn = await executionRoleArn(simAws, {
      roleName: "ChatRole",
      action: "execute-api:ManageConnections",
      resource: `arn:aws:execute-api:*:*:${api.apiId}/dev/POST/@connections/*`,
    });
    const posted = await simAws.runAs({ kind: "arn", arn: roleArn }, async () =>
      makeSimLambdaOutboundHttp({ simAws }).fetch(request),
    );

    // Then the client has both
    assertResponseStatus(posted, 200, await describeResponse(posted));
    expect(socket.messages).toStrictEqual(["intercepted", "bundled"]);

    // And an unsigned request over HTTP is refused by the management API
    const unsigned = await new SimAwsHttp({ simAws }).fetch(
      `${endpoint}/${connectionPath}`,
    );
    assertResponseStatus(unsigned, 403, await describeResponse(unsigned));
    assertStringIncludes(await unsigned.text(), "ManageConnections");
  });

  it("answers ordinary HTTP requests with a 404", async () => {
    // Given a WebSocket API mapped to a custom domain name
    const { simAws, api } = await chat();
    const { domainName } = await simWebSocketApiMappingFactory.make(
      {},
      { simAws, api },
    );

    // When an HTTP client asks it for a page
    const response = await new SimAwsHttp({ simAws }).fetch(
      `https://${domainName}/index.html`,
    );

    // Then there is none
    assertResponseStatus(response, 404, await describeResponse(response));
  });

  it("refuses to map APIs of two protocols to one domain", async () => {
    // Given one domain mapped to a WebSocket API, and one to an HTTP API
    const { simAws, api } = await chat();
    const httpApi = await simHttpApiLambdaProxyFactory.make({}, simAws);
    const service = simAws.apiGatewayV2();
    const forWebSocket = await simWebSocketApiMappingFactory.make(
      { apiMappingKey: "chat" },
      { simAws, api },
    );
    const { domainName: forHttp } = await simWebSocketApiMappingFactory.make(
      {},
      { simAws, api },
    );
    const [mapped] = service.findDomainName(forHttp)?.apiMappings.list() ?? [];
    assertNonNullable(mapped);
    service.findDomainName(forHttp)?.apiMappings.remove(mapped.apiMappingId);
    const mapHttpApi = async (domainName: string): Promise<void> => {
      await service.createApiMapping(
        new CreateApiMappingCommand({
          DomainName: domainName,
          ApiId: httpApi.apiId,
          Stage: "$default",
          ApiMappingKey: "orders",
        }),
      );
    };
    await mapHttpApi(forHttp);

    // When each is mapped to an API of the other protocol
    const besideWebSocket = await assertThrowsErrorAsync(async () => {
      await mapHttpApi(forWebSocket.domainName);
    });
    const besideHttp = await assertThrowsErrorAsync(async () => {
      await simWebSocketApiMappingFactory.make(
        { domainName: forHttp },
        { simAws, api },
      );
    });

    // Then both are refused
    for (const error of [besideWebSocket, besideHttp]) {
      assertInstanceOf(error, SimApiGatewayV2BadRequest);
      assertStringIncludes(
        error.message,
        "shares a custom domain name with no",
      );
    }

    // And a second WebSocket API can still join the first
    const other = await simWebSocketApiLambdaProxyFactory.make(
      { functionName: "other-chat" },
      simAws,
    );
    await simWebSocketApiMappingFactory.make(
      { domainName: forWebSocket.domainName, apiMappingKey: "other" },
      { simAws, api: other },
    );
  });

  it("refuses a base path of two segments", async () => {
    // Given a WebSocket API
    const { simAws, api } = await chat();

    // When it is mapped to a base path an HTTP API could have
    const error = await assertThrowsErrorAsync(async () => {
      await simWebSocketApiMappingFactory.make(
        { apiMappingKey: "v1/chat" },
        { simAws, api },
      );
    });

    // Then the mapping is refused
    assertInstanceOf(error, SimApiGatewayV2BadRequest);
    assertStringIncludes(error.message, "more than one path segment");
  });
});
