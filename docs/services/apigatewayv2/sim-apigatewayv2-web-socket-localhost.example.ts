/**
 * Connecting to a simulated WebSocket API served on localhost.
 */

import {
  CreateApiCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";

import { SimAws } from "@kensio/yulin";
import { serveSimAws } from "@kensio/yulin/serve";

const simAws = new SimAws();
const apiGateway = simAws.apiGatewayV2();

const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);

const srv = await serveSimAws({ simAws, port: 8787 });
const url = srv.localUrl(`${ApiEndpoint}/dev`);

console.log(url.href);
// ws://<api-id>.execute-api.us-east-1.sim-aws.localhost:8787/dev

const socket = new WebSocket(url);
socket.addEventListener("open", () => {
  socket.send(JSON.stringify({ action: "sendMessage", text: "hello" }));
});
socket.addEventListener("message", ({ data }) => {
  // This API has no route for the message, and the client is told so.
  console.log(data); // {"message":"Forbidden", ...}
  socket.close();
});
socket.addEventListener("close", () => {
  void srv.close();
});
