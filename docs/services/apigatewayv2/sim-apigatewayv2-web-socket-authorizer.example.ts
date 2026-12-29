/**
 * Admitting a WebSocket client with a good token, and refusing the others.
 */

import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type {
  SimWebSocketAuthorizerEvent,
  SimWebSocketEvent,
} from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp, SimAwsWebSocketRefused } from "@kensio/yulin/serve";

const simAws = new SimAws();
const lambda = simAws.lambda();
const apiGateway = simAws.apiGatewayV2();

const authorizer = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat-authorizer",
    Role: "arn:aws:iam::111111111111:role/ChatRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimWebSocketAuthorizerEvent) => ({
        principalId: "user-1",
        policyDocument: {
          Version: "2012-10-17",
          Statement: [
            {
              Effect:
                event.queryStringParameters["token"] === "good-token"
                  ? "Allow"
                  : "Deny",
              Action: "execute-api:Invoke",
              Resource: event.methodArn,
            },
          ],
        },
        context: { room: "lobby" },
      })),
    },
  }),
);
const chat = await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat",
    Role: "arn:aws:iam::111111111111:role/ChatRole",
    Code: {
      ZipFile: makeLambdaZipFileInput((event: SimWebSocketEvent) => {
        console.log(event.requestContext.authorizer);
        // { room: "lobby", principalId: "user-1" }

        return { statusCode: 200 };
      }),
    },
  }),
);

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: chat.FunctionArn,
  }),
);
const { AuthorizerId } = await apiGateway.createAuthorizer(
  new CreateAuthorizerCommand({
    ApiId,
    Name: "token",
    AuthorizerType: "REQUEST",
    AuthorizerUri: authorizer.FunctionArn,
    IdentitySource: ["route.request.querystring.token"],
  }),
);
await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "$connect",
    Target: `integrations/${IntegrationId}`,
    AuthorizationType: "CUSTOM",
    AuthorizerId,
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const apiArn = `arn:aws:execute-api:us-east-1:888888888888:${ApiId}`;
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "chat-authorizer",
    StatementId: "authorizer-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/authorizers/${AuthorizerId}`,
  }),
);
await lambda.addPermission(
  new AddPermissionCommand({
    FunctionName: "chat",
    StatementId: "connect-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/*/$connect`,
  }),
);

const http = new SimAwsHttp({ simAws });

const socket = await http.connectWebSocket(
  `${ApiEndpoint}/dev?token=good-token`,
);
console.log(socket.isOpen);
// true

try {
  await http.connectWebSocket(`${ApiEndpoint}/dev?token=other`);
} catch (error) {
  if (error instanceof SimAwsWebSocketRefused) {
    console.log(error.statusCode);
    // 403
  }
}
