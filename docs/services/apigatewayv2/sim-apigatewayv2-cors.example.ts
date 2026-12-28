/**
 * Answering a browser's preflight request from a simulated HTTP API.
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
    Name: "orders",
    ProtocolType: "HTTP",
    CorsConfiguration: {
      AllowOrigins: ["https://app.example.com"],
      AllowMethods: ["GET", "POST"],
      AllowHeaders: ["authorization", "content-type"],
      MaxAge: 300,
    },
  }),
);

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "$default", AutoDeploy: true }),
);

const srv = await serveSimAws({ simAws });

const preflight = await fetch(srv.localUrl(`${ApiEndpoint}/orders`), {
  method: "OPTIONS",
  headers: {
    origin: "https://app.example.com",
    "access-control-request-method": "POST",
  },
});

console.log(preflight.status); // 204
console.log(preflight.headers.get("access-control-allow-methods")); // "GET,POST"

await srv.close();
