/**
 * Replying to a WebSocket client with what a route's function returns.
 */

import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateRouteResponseCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "status",
    Role: "arn:aws:iam::111111111111:role/StatusRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() => ({
        statusCode: 200,
        body: "online",
      })),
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
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "status",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `arn:aws:execute-api:us-east-1:888888888888:${ApiId}/*`,
  }),
);

const lambda = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
  }),
);
const { RouteId } = await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "status",
    Target: `integrations/${lambda.IntegrationId}`,
  }),
);
await apiGateway.createRouteResponse(
  new CreateRouteResponseCommand({
    ApiId,
    RouteId,
    RouteResponseKey: "$default",
  }),
);

const mock = await apiGateway.createIntegration(
  new CreateIntegrationCommand({ ApiId, IntegrationType: "MOCK" }),
);
await apiGateway.createRoute(
  new CreateRouteCommand({
    ApiId,
    RouteKey: "ping",
    Target: `integrations/${mock.IntegrationId}`,
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
  `${ApiEndpoint}/dev`,
);
await socket.send(JSON.stringify({ action: "status" }));
await socket.send(JSON.stringify({ action: "ping" }));

console.log(socket.messages); // ["online"]
