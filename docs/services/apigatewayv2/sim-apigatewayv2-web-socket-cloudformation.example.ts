/**
 * Deploying a simulated WebSocket API from a CloudFormation template.
 */

import { SimAws } from "@kensio/yulin";
import type { SimWebSocketEvent } from "@kensio/yulin/apigatewayv2";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const ApiId = { Ref: "Chat" };
const Target = { "Fn::Join": ["/", ["integrations", { Ref: "Integration" }]] };

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "chat-stack",
  template: {
    Resources: {
      Handler: {
        Type: "AWS::Lambda::Function",
        Properties: { Role: "arn:aws:iam::111111111111:role/ChatRole" },
      },
      HandlerPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          Action: "lambda:InvokeFunction",
          FunctionName: { Ref: "Handler" },
          Principal: "apigateway.amazonaws.com",
          SourceArn: {
            "Fn::Join": [
              "",
              [{ "Fn::GetAtt": ["Chat", "ExecuteApiArn"] }, "/*"],
            ],
          },
        },
      },
      Chat: {
        Type: "AWS::ApiGatewayV2::Api",
        Properties: {
          Name: "chat",
          ProtocolType: "WEBSOCKET",
          RouteSelectionExpression: "$request.body.action",
        },
      },
      Integration: {
        Type: "AWS::ApiGatewayV2::Integration",
        Properties: {
          ApiId,
          IntegrationType: "AWS_PROXY",
          IntegrationUri: { "Fn::GetAtt": ["Handler", "Arn"] },
        },
      },
      ConnectRoute: {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: { ApiId, RouteKey: "$connect", Target },
      },
      SendMessageRoute: {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: { ApiId, RouteKey: "sendMessage", Target },
      },
      Stage: {
        Type: "AWS::ApiGatewayV2::Stage",
        Properties: { ApiId, StageName: "dev", AutoDeploy: true },
      },
    },
    Outputs: {
      Endpoint: { Value: { "Fn::GetAtt": ["Chat", "ApiEndpoint"] } },
    },
  },
  bindings: [
    {
      logicalId: "Handler",
      handler: (event: SimWebSocketEvent): { statusCode: number } => {
        console.log(event.requestContext.routeKey);

        return { statusCode: 200 };
      },
    },
  ],
});
await stack.waitForDeployComplete();

const endpoint = stack.outputs.get("Endpoint")?.value as string;
const socket = await new SimAwsHttp({ simAws }).connectWebSocket(
  `${endpoint}/dev`,
);
await socket.send(JSON.stringify({ action: "sendMessage" }));
// "$connect"
// "sendMessage"
