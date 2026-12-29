import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
  assertTypeString,
} from "@kensio/smartass";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Slower local integration test. Calls the real CDK CLI to synth the output
 * template file, then connects clients to the deployed WebSocket APIs.
 */
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAwsWebSocketRefused } from "../../../../serve/http/web-socket/sim-aws-web-socket.error.js";
import type { SimWebSocketEvent } from "../../../apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simAwsCallerHeaderName } from "../../../iam/request/sim-aws-caller-header.js";
import { TemporaryDirectory } from "../../../../util/filesystem/temporary-directory.js";
import { TestCdkProject } from "../../../../util/filesystem/test-cdk-project.js";

const accountId = "111111111111";

const authorizerSource = `
exports.handler = async (event) => ({
  principalId: "user-1",
  policyDocument: {
    Version: "2012-10-17",
    Statement: [{
      Effect: event.queryStringParameters.token === "open" ? "Allow" : "Deny",
      Action: "execute-api:Invoke",
      Resource: event.methodArn,
    }],
  },
});
`;

const cdkApp = `
import * as cdk from "aws-cdk-lib/core";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";

const app = new cdk.App();
const stack = new cdk.Stack(app, "TestStack", {
  env: { account: "${accountId}", region: "eu-west-2" },
});

const makeFunction = (id, functionName, source) =>
  new lambda.Function(stack, id, {
    functionName,
    runtime: lambda.Runtime.NODEJS_22_X,
    handler: "index.handler",
    code: lambda.Code.fromInline(source),
  });

const chat = makeFunction("Chat", "chat", "exports.handler = async () => ({});");
const authorizer = makeFunction(
  "Authorizer",
  "chat-authorizer",
  ${JSON.stringify(authorizerSource)},
);

const makeApi = (id, connectAuthorizer) => {
  const api = new apigwv2.WebSocketApi(stack, id, {
    connectRouteOptions: {
      integration: new integrations.WebSocketLambdaIntegration("Connect", chat),
      authorizer: connectAuthorizer,
    },
  });
  const stage = new apigwv2.WebSocketStage(stack, id + "Dev", {
    webSocketApi: api,
    stageName: "dev",
    autoDeploy: true,
  });
  new cdk.CfnOutput(stack, id + "Url", { value: stage.url });

  return api;
};

makeApi("Token", new authorizers.WebSocketLambdaAuthorizer("Auth", authorizer, {
  identitySource: ["route.request.querystring.token"],
}));
const signed = makeApi("Signed", new authorizers.WebSocketIamAuthorizer());

const client = new iam.Role(stack, "Client", {
  roleName: "ChatClient",
  assumedBy: new iam.AccountRootPrincipal(),
});
client.addToPolicy(new iam.PolicyStatement({
  actions: ["execute-api:Invoke"],
  resources: [signed.arnForExecuteApiV2("$connect", "dev")],
}));

app.synth();
`;

describe("Sim CDK WebSocket API authorizers local integration", () => {
  it("guards $connect with CDK's Lambda and IAM authorizers", async () => {
    // Given a synthesized stack with one API behind a
    // WebSocketLambdaAuthorizer, and one behind a WebSocketIamAuthorizer
    const cdkProject = new TestCdkProject({
      projectDirectory: new TemporaryDirectory(),
    });
    await cdkProject.writeCdkAppFile(cdkApp);
    const cdkOutDirectory = await cdkProject.synth();

    // When it is deployed
    const simAws = new SimAws({
      defaultAccountId: accountId,
      defaultRegionName: "eu-west-2",
    });
    const events: SimWebSocketEvent[] = [];
    const stack = await simAws.cloudFormation().deployTemplateFile({
      templatePath: path.join(cdkOutDirectory, "TestStack.template.json"),
      bindings: [
        {
          functionName: "chat",
          handler: (event: SimWebSocketEvent) => {
            events.push(event);

            return { statusCode: 200 };
          },
        },
      ],
    });
    await stack.waitForDeployComplete();
    expect(stack.skippedResources).toStrictEqual([]);

    const http = new SimAwsHttp({ simAws });
    const url = (name: string): string => {
      const value = stack.outputs.get(name)?.value;
      assertTypeString(value);

      return value;
    };
    const refusedStatus = async (address: string): Promise<number> => {
      const error = await assertThrowsErrorAsync(async () => {
        await http.connectWebSocket(address);
      });
      assertInstanceOf(error, SimAwsWebSocketRefused);

      return error.statusCode;
    };

    // Then the Lambda authorizer admits the client with the good token alone
    const tokenUrl = url("TokenUrl");
    await http.connectWebSocket(`${tokenUrl}?token=open`);
    assertIdentical(await refusedStatus(`${tokenUrl}?token=other`), 403);
    assertIdentical(await refusedStatus(tokenUrl), 401);
    expect(
      events.map(({ requestContext }) => requestContext.authorizer),
    ).toStrictEqual([{ principalId: "user-1" }]);

    // And IAM admits the Role the stack allowed, and no unsigned client
    const signedUrl = url("SignedUrl");
    const roleArn = `arn:aws:iam::${accountId}:role/ChatClient`;
    await http.connectWebSocket(signedUrl, {
      headers: { [simAwsCallerHeaderName]: roleArn },
    });
    assertIdentical(await refusedStatus(signedUrl), 403);
    assertIdentical(events[1]?.requestContext.identity.userArn, roleArn);
  });
});
