import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  assertArrayLength,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertTypeString,
  assertUndefined,
} from "@kensio/smartass";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Slower local integration test. Calls the real CDK CLI to synth the output
 * template file, then connects a client to the deployed WebSocket API.
 */
import { SimSdk } from "../../../../sdk/sim-sdk.js";
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import type { SimWebSocketEvent } from "../../../apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { CfnTemplateBodyRecord } from "../../template/sim-cfn-template.js";
import { TemporaryDirectory } from "../../../../util/filesystem/temporary-directory.js";
import { TestCdkProject } from "../../../../util/filesystem/test-cdk-project.js";

const cdkApp = `
import * as cdk from "aws-cdk-lib/core";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";

const app = new cdk.App();
const stack = new cdk.Stack(app, "TestStack", {
  env: { account: "111111111111", region: "eu-west-2" },
});

const makeFunction = (id, functionName) =>
  new lambda.Function(stack, id, {
    functionName,
    runtime: lambda.Runtime.NODEJS_22_X,
    handler: "index.handler",
    code: lambda.Code.fromInline("exports.handler = async () => ({});"),
  });

const lifecycle = makeFunction("Lifecycle", "chat-lifecycle");
const send = makeFunction("Send", "chat-send");
const integration = (id, handler) =>
  new integrations.WebSocketLambdaIntegration(id, handler);

const api = new apigwv2.WebSocketApi(stack, "Chat", {
  connectRouteOptions: { integration: integration("Connect", lifecycle) },
  disconnectRouteOptions: { integration: integration("Disconnect", lifecycle) },
});
api.addRoute("sendMessage", { integration: integration("SendMessage", send) });
api.addRoute("status", {
  integration: integration("Status", lifecycle),
  returnResponse: true,
});
api.addRoute("ping", {
  integration: new integrations.WebSocketMockIntegration("Ping"),
});

const stage = new apigwv2.WebSocketStage(stack, "Dev", {
  webSocketApi: api,
  stageName: "dev",
  autoDeploy: true,
  domainMapping: {
    domainName: new apigwv2.DomainName(stack, "Domain", {
      domainName: "chat.example.com",
      certificate: acm.Certificate.fromCertificateArn(
        stack,
        "Certificate",
        "arn:aws:acm:eu-west-2:111111111111:certificate/chat",
      ),
    }),
    mappingKey: "live",
  },
  accessLogSettings: {
    destination: new apigwv2.LogGroupLogDestination(
      new logs.LogGroup(stack, "Access", { logGroupName: "chat-access" }),
    ),
  },
});
stage.grantManagementApiAccess(send);

new cdk.CfnOutput(stack, "Url", { value: stage.url });
new cdk.CfnOutput(stack, "CallbackUrl", { value: stage.callbackUrl });
new cdk.CfnOutput(stack, "ApiEndpoint", { value: api.apiEndpoint });

app.synth();
`;

describe("Sim CDK WebSocket API deployment local integration", () => {
  interface Chat {
    readonly events: SimWebSocketEvent[];
    /** What sending a reply through the management API failed with. */
    readonly replyErrors: unknown[];
    readonly output: (name: string) => string;
    readonly teardown: () => Promise<void>;
  }

  /**
   * The template with one action it grants swapped for one of no use here, or
   * the template itself when there is no action to withhold.
   */
  function withoutAction(
    template: CfnTemplateBodyRecord,
    action: string | undefined,
  ): CfnTemplateBodyRecord {
    if (action === undefined) {
      return template;
    }

    return JSON.parse(
      JSON.stringify(template).replaceAll(
        `"${action}"`,
        '"lambda:GetFunction"',
      ),
    ) as CfnTemplateBodyRecord;
  }

  /**
   * Deploy a template with handlers that record their events, the one behind
   * `sendMessage` replying through the stage's callback URL.
   */
  async function deployChat(
    simAws: SimAws,
    simSdk: SimSdk,
    templatePath: string,
    withheldAction?: string,
  ): Promise<Chat> {
    const events: SimWebSocketEvent[] = [];
    const replyErrors: unknown[] = [];
    const stack = await simAws.cloudFormation().deployTemplateFile({
      templatePath,
      transform: (template) => withoutAction(template, withheldAction),
      bindings: [
        {
          functionName: "chat-lifecycle",
          handler: (event: SimWebSocketEvent) => {
            events.push(event);

            return { statusCode: 200, body: "online" };
          },
        },
        {
          functionName: "chat-send",
          handler: async (event: SimWebSocketEvent) => {
            events.push(event);

            try {
              await management.send(
                new PostToConnectionCommand({
                  ConnectionId: event.requestContext.connectionId,
                  Data: "received",
                }),
              );
            } catch (error) {
              replyErrors.push(error);
            }

            return { statusCode: 200 };
          },
        },
      ],
    });
    await stack.waitForDeployComplete();

    const output = (name: string): string => {
      const value = stack.outputs.get(name)?.value;
      assertTypeString(value);

      return value;
    };
    const management = new ApiGatewayManagementApiClient({
      region: "eu-west-2",
      endpoint: output("CallbackUrl"),
    });
    simSdk.intercept(management);

    return {
      events,
      replyErrors,
      output,
      teardown: async () => {
        await stack.teardown();
      },
    };
  }

  function simAwsForStack(): SimAws {
    return new SimAws({
      defaultAccountId: "111111111111",
      defaultRegionName: "eu-west-2",
    });
  }

  it("serves a CDK-deployed WebSocket API through its own grants", async () => {
    // Given a synthesized stack with a WebSocketApi, a WebSocketStage and a
    // grant to manage its connections
    const cdkProject = new TestCdkProject({
      projectDirectory: new TemporaryDirectory(),
    });
    await cdkProject.writeCdkAppFile(cdkApp);
    const cdkOutDirectory = await cdkProject.synth();
    const templatePath = path.join(cdkOutDirectory, "TestStack.template.json");

    // When it is deployed, and a client connects to the stage's URL
    const simAws = simAwsForStack();
    using simSdk = new SimSdk({ simAws });
    const chat = await deployChat(simAws, simSdk, templatePath);
    const http = new SimAwsHttp({ simAws });
    const socket = await http.connectWebSocket(chat.output("Url"));
    await socket.send(JSON.stringify({ action: "sendMessage" }));

    // Then the handler replied to it through the callback URL
    expect(chat.replyErrors).toStrictEqual([]);
    expect(socket.messages).toStrictEqual(["received"]);

    // And the API's own endpoint reaches the same stage
    assertStringIncludes(chat.output("ApiEndpoint"), "wss://");
    const other = await http.connectWebSocket(
      `${chat.output("ApiEndpoint")}/dev`,
    );
    assertTrue(other.isOpen);

    // And the route with returnResponse replies, and the mock one is taken
    await other.send(JSON.stringify({ action: "status" }));
    await other.send(JSON.stringify({ action: "ping" }));
    expect(other.messages).toStrictEqual(["online"]);

    // And a client of the custom domain name reaches the stage too
    const mapped = await http.connectWebSocket("wss://chat.example.com/live");
    await mapped.close();

    // And the access log has a line for each event so far
    const { events: logged = [] } = await simAws
      .logs()
      .filterLogEvents(
        new FilterLogEventsCommand({ logGroupName: "chat-access" }),
      );
    assertArrayLength(logged, 7);

    // And closing the first client reached $disconnect
    await socket.close();
    expect(
      chat.events.map(({ requestContext }) => requestContext.routeKey),
    ).toStrictEqual([
      "$connect",
      "sendMessage",
      "$connect",
      "status",
      "$connect",
      "$disconnect",
      "$disconnect",
    ]);

    // And deleting the stack removes the API
    const apiId = new URL(chat.output("ApiEndpoint")).hostname.split(".", 1)[0];
    assertNonNullable(apiId);
    await chat.teardown();
    assertUndefined(simAws.apiGatewayV2().findWebSocketApi(apiId));

    // Given the same stack without the action grantManagementApiAccess allows
    const ungranted = simAwsForStack();
    using ungrantedSdk = new SimSdk({ simAws: ungranted });
    const silent = await deployChat(
      ungranted,
      ungrantedSdk,
      templatePath,
      "execute-api:ManageConnections",
    );

    // When a client sends the same message
    const unanswered = await new SimAwsHttp({
      simAws: ungranted,
    }).connectWebSocket(silent.output("Url"));
    await unanswered.send(JSON.stringify({ action: "sendMessage" }));

    // Then the reply is refused
    expect(unanswered.messages).toStrictEqual([]);
    assertArrayLength(silent.replyErrors, 1);
    assertStringIncludes(
      String(silent.replyErrors[0]),
      "execute-api:ManageConnections",
    );

    // Given the same stack whose permissions allow no invocation
    const unpermitted = simAwsForStack();
    using unpermittedSdk = new SimSdk({ simAws: unpermitted });
    const closed = await deployChat(
      unpermitted,
      unpermittedSdk,
      templatePath,
      "lambda:InvokeFunction",
    );

    // When a client connects
    const error = await assertThrowsErrorAsync(async () => {
      await new SimAwsHttp({ simAws: unpermitted }).connectWebSocket(
        closed.output("Url"),
      );
    });

    // Then $connect could not invoke its function
    assertStringIncludes(error.message, "refused with status 500");
    expect(closed.events).toStrictEqual([]);
  });
});
