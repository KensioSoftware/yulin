import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { connectToStack } from "../../../../../test/apigatewayv2/cfn-web-socket.js";
import {
  deployHttpApi,
  simAwsInEuWest2,
} from "../../../../../test/apigatewayv2/cfn-deploy.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { simCfnWebSocketApiTemplateFactory } from "../../cfn/sim-cfn-web-socket-api-template.factory.js";

describe("The access log of a sim WebSocket API stage", () => {
  /** What a stage logs. Each test reads the variables it is about. */
  const variables = [
    "eventType",
    "routeKey",
    "status",
    "error.message",
    "integration.status",
    "integration.integrationStatus",
    "integration.error",
  ];

  interface Chat {
    readonly simAws: SimAws;
    readonly stack: SimCfnDeployedStack;
    /** The values of each line the stage has written. */
    readonly lines: () => Promise<string[][]>;
  }

  /** Deploy an API whose stage logs the given variables of each event. */
  async function chat(
    handlerSource: string,
    routes: Readonly<Record<string, string>>,
    logged: readonly string[] = variables,
    stageProperties: SimCfnTemplateValueRecord = {},
  ): Promise<Chat> {
    const simAws = simAwsInEuWest2();
    simAws.clock().freeze();
    const stack = await deployHttpApi(
      simAws,
      simCfnWebSocketApiTemplateFactory.make({
        handlerSource,
        routes,
        stageProperties: {
          ...stageProperties,
          AccessLogSettings: {
            DestinationArn: `arn:aws:logs:eu-west-2:${simAws.defaultAccountId}:log-group:chat`,
            Format: logged.map((name) => `$context.${name}`).join("|"),
          },
        },
      }),
    );

    return {
      simAws,
      stack,
      lines: async () => {
        const { events = [] } = await simAws
          .logs()
          .filterLogEvents(
            new FilterLogEventsCommand({ logGroupName: "chat" }),
          );

        return events.map(({ message }) => message.split("|"));
      },
    };
  }

  const succeeds = "exports.handler = async () => ({ statusCode: 204 });";

  it("writes a line for each connection event and message", async () => {
    // Given a stage logging which event and connection each line is for
    const { simAws, stack, lines } = await chat(
      succeeds,
      { ConnectRoute: "$connect", DisconnectRoute: "$disconnect" },
      ["connectionId", "eventType", "routeKey", "status"],
    );

    // When a client connects, sends two messages and leaves
    const socket = await connectToStack(simAws, stack);
    await socket.send("one");
    await socket.send("two");
    await socket.close();

    // Then the log group has a line for each
    const { connectionId } = socket;
    expect(await lines()).toStrictEqual([
      [connectionId, "CONNECT", "$connect", "200"],
      [connectionId, "MESSAGE", "$default", "200"],
      [connectionId, "MESSAGE", "$default", "200"],
      [connectionId, "DISCONNECT", "$disconnect", "200"],
    ]);
  });

  it("logs the events that have no route", async () => {
    // Given an API with a $default route and no others
    const { simAws, stack, lines } = await chat(succeeds, {});

    // When a client connects and leaves
    const socket = await connectToStack(simAws, stack);
    await socket.close();

    // Then both are logged, with nothing for an integration
    expect(await lines()).toStrictEqual([
      ["CONNECT", "$connect", "200", "-", "-", "-", "-"],
      ["DISCONNECT", "$disconnect", "200", "-", "-", "-", "-"],
    ]);
  });

  it("logs the status a function returned and the one Lambda gave", async () => {
    // Given a function that answers with a status of its own
    const { simAws, stack, lines } = await chat(succeeds, {});

    // When it takes a message
    const socket = await connectToStack(simAws, stack);
    await socket.send("hello");

    // Then the line tells the two apart
    const logged = await lines();
    expect(logged.at(-1)).toStrictEqual([
      "MESSAGE",
      "$default",
      "200",
      "-",
      "204",
      "200",
      "-",
    ]);
  });

  it("logs a client that $connect refused", async () => {
    // Given a $connect function that turns clients away
    const { simAws, stack, lines } = await chat(
      "exports.handler = async () => ({ statusCode: 401 });",
      { ConnectRoute: "$connect" },
    );

    // When a client asks to connect
    await assertThrowsErrorAsync(async () => {
      await connectToStack(simAws, stack);
    });

    // Then its line has the status it was refused with
    expect(await lines()).toStrictEqual([
      ["CONNECT", "$connect", "401", "-", "401", "200", "-"],
    ]);
  });

  it("logs a function that threw", async () => {
    // Given a function that fails on every event
    const { simAws, stack, lines } = await chat(
      'exports.handler = async () => { throw new Error("broken"); };',
      { DisconnectRoute: "$disconnect" },
    );

    // When a client sends it a message and leaves
    const socket = await connectToStack(simAws, stack);
    await socket.send("hello");
    await socket.close();

    // Then both lines say so, and the message has the error the client saw
    const error = "The function returned an error";
    const logged = await lines();
    expect(logged.slice(1)).toStrictEqual([
      [
        "MESSAGE",
        "$default",
        "500",
        "Internal server error",
        "-",
        "200",
        error,
      ],
      ["DISCONNECT", "$disconnect", "500", "-", "-", "200", error],
    ]);
  });

  it("logs messages and clients over the throttle", async () => {
    // Given a stage that allows no messages, and one that allows no clients
    const throttle = (routeKey: string): SimCfnTemplateValueRecord => ({
      RouteSettings: {
        [routeKey]: { ThrottlingBurstLimit: 0, ThrottlingRateLimit: 0 },
      },
    });
    const routes = { ConnectRoute: "$connect" };
    const silent = await chat(
      succeeds,
      routes,
      variables,
      throttle("$default"),
    );
    const full = await chat(succeeds, routes, variables, throttle("$connect"));

    // When a client sends the first a message, and one connects to the second
    const socket = await connectToStack(silent.simAws, silent.stack);
    await socket.send("hello");
    await assertThrowsErrorAsync(async () => {
      await connectToStack(full.simAws, full.stack);
    });

    // Then both are logged as throttled
    const throttled = ["429", "Too Many Requests", "-", "-", "-"];
    const messages = await silent.lines();
    expect(messages.at(-1)).toStrictEqual([
      "MESSAGE",
      "$default",
      ...throttled,
    ]);
    expect(await full.lines()).toStrictEqual([
      ["CONNECT", "$connect", ...throttled],
    ]);
  });

  it("logs a message no route takes", async () => {
    // Given an API whose one message route is keyed
    const { simAws, stack, lines } = await chat(succeeds, {
      DefaultRoute: "join",
    });

    // When a client sends a message for another
    const socket = await connectToStack(simAws, stack);
    await socket.send(JSON.stringify({ action: "leave" }));

    // Then its line names no route
    const logged = await lines();
    expect(logged.at(-1)).toStrictEqual([
      "MESSAGE",
      "-",
      "403",
      "Forbidden",
      "-",
      "-",
      "-",
    ]);
  });
});
