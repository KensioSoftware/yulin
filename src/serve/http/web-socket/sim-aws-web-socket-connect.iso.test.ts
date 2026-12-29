import { DeleteFunctionCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  simWebSocketApiLambdaProxyFactory,
  type SimWebSocketApiLambdaProxyInput,
} from "../../../service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { SimAws } from "../../../service/aws/sim-aws.js";
import { SimAwsHttp } from "../sim-aws-http.js";
import { SimAwsLocalUrl } from "../url/sim-aws-local-url.js";
import { SimAwsWebSocketRefused } from "./sim-aws-web-socket.error.js";

describe("Connecting to a sim WebSocket API", () => {
  /** Connect to a new API, and give back the refusal. */
  async function refused(
    input: Partial<SimWebSocketApiLambdaProxyInput>,
    path = "/dev",
  ): Promise<SimAwsWebSocketRefused> {
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(input, simAws);
    const error = await assertThrowsErrorAsync(async () => {
      await new SimAwsHttp({ simAws }).connectWebSocket(
        `${api.apiEndpoint}${path}`,
      );
    });
    assertInstanceOf(error, SimAwsWebSocketRefused);
    expect(api.connections.list()).toStrictEqual([]);

    return error;
  }

  it("opens on an API with no $connect route", async () => {
    // Given an API routing $default alone
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a client connects
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // Then the connection is open, and held by the API
    assertTrue(socket.isOpen);
    assertIdentical(socket.protocol, "");
    assertArrayLength(api.connections.list(), 1);
  });

  it("opens on the local form of the endpoint", async () => {
    // Given the URL a client of the local server would use
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const url = new SimAwsLocalUrl({
      input: `https://${api.hostname}/dev`,
    })
      .toString()
      .replace("http:", "ws:");

    // When a client connects to it
    const socket = await new SimAwsHttp({ simAws }).connectWebSocket(url);

    // Then the connection is open
    assertTrue(socket.isOpen);
  });

  it("runs $connect before the connection is open", async () => {
    // Given a $connect handler that looks for its own connection
    const simAws = new SimAws();
    const openDuringConnect: number[] = [];
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$connect"],
        handler: (event) => {
          const held = simAws
            .apiGatewayV2()
            .findWebSocketApi(event.requestContext.apiId)
            ?.connections.list();
          openDuringConnect.push(held?.length ?? -1);

          return { statusCode: 200 };
        },
      },
      simAws,
    );

    // When a client connects
    await new SimAwsHttp({ simAws }).connectWebSocket(`${api.apiEndpoint}/dev`);

    // Then the connection was only opened afterwards
    expect(openDuringConnect).toStrictEqual([0]);
    assertArrayLength(api.connections.list(), 1);
  });

  it.each([
    ["throws", 502, (): never => assertUnreachableHandler()],
    ["returns no status", 502, (): undefined => undefined],
    [
      "returns an error status",
      401,
      (): object => ({ statusCode: 401, body: "no" }),
    ],
  ])(
    "stays closed when the $connect handler %s",
    async (_name, statusCode, handler) => {
      // Given a $connect handler that does not accept the client
      // When a client connects
      const error = await refused({ routeKeys: ["$connect"], handler });

      // Then the upgrade is answered with a status, and nothing opens
      assertIdentical(error.statusCode, statusCode);
      expect(error.message).toContain(String(statusCode));
    },
  );

  /** What a broken handler does. */
  function assertUnreachableHandler(): never {
    throw new Error("The table is missing");
  }

  it.each([
    ["no stage", {}, ""],
    ["a stage that is not there", {}, "/live"],
    ["a path under the stage", {}, "/dev/rooms"],
    ["a disabled endpoint", { disableExecuteApiEndpoint: true }, "/dev"],
  ])("refuses a URL with %s", async (_name, input, path) => {
    // Given a URL that reaches no stage of the API
    // When a client connects to it
    const error = await refused(input, path);

    // Then it is forbidden
    assertIdentical(error.statusCode, 403);
  });

  it("refuses another hostname that resolves to the API", async () => {
    // Given a DNS record pointing at the API's generated endpoint
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    const { HostedZone } = await simAws.route53().createHostedZone({
      input: { Name: "example.com", CallerReference: "chat" },
    });
    await simAws.route53().changeResourceRecordSets({
      input: {
        HostedZoneId: HostedZone?.Id,
        ChangeBatch: {
          Changes: [
            {
              Action: "CREATE",
              ResourceRecordSet: {
                Name: "chat.example.com",
                Type: "CNAME",
                TTL: 60,
                ResourceRecords: [{ Value: api.logicalHostname }],
              },
            },
          ],
        },
      },
    });
    await simAws.backgroundTasksComplete();

    // When a client connects through it
    const connecting = new SimAwsHttp({ simAws }).connectWebSocket(
      "wss://chat.example.com/dev",
    );

    // Then it is forbidden, since no custom domain maps the API
    await expect(connecting).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses a client over the stage's $connect throttle", async () => {
    // Given a stage that admits one connection
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);
    await simAws.apiGatewayV2().createStage({
      input: {
        ApiId: api.apiId,
        StageName: "slow",
        AutoDeploy: true,
        DefaultRouteSettings: {
          ThrottlingBurstLimit: 1,
          ThrottlingRateLimit: 1,
        },
      },
    });
    const http = new SimAwsHttp({ simAws });
    const url = `${api.apiEndpoint}/slow`;
    const socket = await http.connectWebSocket(url);

    // When a second client connects
    // Then it is told to slow down
    await expect(http.connectWebSocket(url)).rejects.toMatchObject({
      statusCode: 429,
    });

    // And the first client's messages are throttled on their own route
    await socket.send("one");
    await socket.send("two");
    expect(
      socket.messages.map((text) => JSON.parse(text) as unknown),
    ).toStrictEqual([
      {
        message: "Too Many Requests",
        connectionId: expect.any(String) as string,
        requestId: expect.any(String) as string,
      },
    ]);
  });

  it.each([
    "wss://aaaaaaaaaa.execute-api.us-east-1.amazonaws.com/dev",
    "wss://chat.example.com/dev",
  ])("refuses %s, where there is no WebSocket API", async (url) => {
    // Given a simulated AWS with no APIs
    const http = new SimAwsHttp();

    // When a client connects
    const connecting = http.connectWebSocket(url);

    // Then it is refused
    await expect(connecting).rejects.toThrow(SimAwsWebSocketRefused);
  });

  it("refuses an upgrade whose caller cannot be read", async () => {
    // Given an upgrade request naming a caller that is not an ARN
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a client connects with it
    const connecting = new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
      { headers: { "x-sim-aws-caller": "nobody at all" } },
    );

    // Then it is answered as any such request is
    await expect(connecting).rejects.toMatchObject({ statusCode: 400 });
  });

  it("fails a connection whose function has been deleted", async () => {
    // Given an API whose $connect function has gone
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      { routeKeys: ["$connect"] },
      simAws,
    );
    await simAws
      .lambda()
      .deleteFunction(new DeleteFunctionCommand({ FunctionName: "chat" }));

    // When a client connects
    const connecting = new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
    );

    // Then the API answers for the integration it could not invoke
    await expect(connecting).rejects.toMatchObject({ statusCode: 500 });
  });

  it.each([
    ["headers", { headers: { "Sec-WebSocket-Protocol": "chat.v2" } }],
    [
      "multiValueHeaders",
      { multiValueHeaders: { "Sec-WebSocket-Protocol": ["chat.v2"] } },
    ],
  ])("agrees a subprotocol returned in %s", async (_name, returned) => {
    // Given a handler that accepts one of the client's subprotocols
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make(
      {
        routeKeys: ["$connect"],
        handler: () => ({ statusCode: 200, ...returned }),
      },
      simAws,
    );
    const http = new SimAwsHttp({ simAws });
    const url = `${api.apiEndpoint}/dev`;

    // When a client offers it, then the socket has it
    const socket = await http.connectWebSocket(url, {
      protocols: ["chat.v1", "chat.v2"],
    });
    assertIdentical(socket.protocol, "chat.v2");

    // When a client offers another, then the client drops the connection
    await expect(
      http.connectWebSocket(url, { protocols: ["chat.v1"] }),
    ).rejects.toThrow(/answered with chat\.v2/);
    assertArrayLength(api.connections.list(), 1);
  });

  it("drops a connection given no subprotocol after offering one", async () => {
    // Given an API whose handler never answers with a subprotocol
    const simAws = new SimAws();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a client offers one
    const connecting = new SimAwsHttp({ simAws }).connectWebSocket(
      `${api.apiEndpoint}/dev`,
      { protocols: ["chat.v1"] },
    );

    // Then the client gives up, as a browser does
    await expect(connecting).rejects.toThrow(/answered with none/);
    expect(api.connections.list()).toStrictEqual([]);
  });
});
