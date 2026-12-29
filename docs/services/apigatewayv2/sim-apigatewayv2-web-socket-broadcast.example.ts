/**
 * Replying to a WebSocket client and broadcasting to the others.
 */

import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import {
  CreateApiCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  CreateTableCommand,
  DeleteItemCommand,
  DynamoDBClient,
  paginateScan,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import type { SimWebSocketEvent } from "@kensio/yulin/apigatewayv2";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimSdk } from "@kensio/yulin/sdk";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const simSdk = new SimSdk({ simAws });
simSdk.intercept(DynamoDBClient);
simSdk.intercept(ApiGatewayManagementApiClient);

const TableName = "connections";
const dynamoDb = new DynamoDBClient({ region: "us-east-1" });

const handler = async (
  event: SimWebSocketEvent,
): Promise<{ statusCode: number }> => {
  const { connectionId, domainName, routeKey, stage } = event.requestContext;
  const Key = { connectionId: { S: connectionId } };

  if (routeKey === "$connect") {
    await dynamoDb.send(new PutItemCommand({ TableName, Item: Key }));
  } else if (routeKey === "$disconnect") {
    await dynamoDb.send(new DeleteItemCommand({ TableName, Key }));
  } else if ("body" in event) {
    const management = new ApiGatewayManagementApiClient({
      region: "us-east-1",
      endpoint: `https://${domainName}/${stage}`,
    });
    const pages = paginateScan({ client: dynamoDb }, { TableName });

    for await (const { Items = [] } of pages) {
      for (const { connectionId: item } of Items) {
        const Data = item?.S === connectionId ? "sent" : event.body;

        await management.send(
          new PostToConnectionCommand({ ConnectionId: item?.S, Data }),
        );
      }
    }
  }

  return { statusCode: 200 };
};

await simAws.dynamoDb().createTable(
  new CreateTableCommand({
    TableName,
    AttributeDefinitions: [
      { AttributeName: "connectionId", AttributeType: "S" },
    ],
    KeySchema: [{ AttributeName: "connectionId", KeyType: "HASH" }],
    BillingMode: "PAY_PER_REQUEST",
  }),
);

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ChatRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "lambda.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      ],
    }),
  }),
);

const { FunctionArn } = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "chat",
    Role: Role.Arn,
    Code: { ZipFile: makeLambdaZipFileInput(handler) },
  }),
);

const apiGateway = simAws.apiGatewayV2();
const { ApiId, ApiEndpoint } = await apiGateway.createApi(
  new CreateApiCommand({
    Name: "chat",
    ProtocolType: "WEBSOCKET",
    RouteSelectionExpression: "$request.body.action",
  }),
);
const apiArn = `arn:aws:execute-api:us-east-1:${simAws.defaultAccountId}:${ApiId}`;

// The function's role can post to this API's connections and use the table.
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "ChatRole",
    PolicyName: "chat",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Action: "execute-api:ManageConnections",
          Resource: `${apiArn}/dev/POST/@connections/*`,
        },
        {
          Effect: "Allow",
          Action: ["dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:Scan"],
          Resource: "arn:aws:dynamodb:us-east-1:*:table/connections",
        },
      ],
    }),
  }),
);

const { IntegrationId } = await apiGateway.createIntegration(
  new CreateIntegrationCommand({
    ApiId,
    IntegrationType: "AWS_PROXY",
    IntegrationUri: FunctionArn,
  }),
);

for (const RouteKey of ["$connect", "$disconnect", "$default"]) {
  await apiGateway.createRoute(
    new CreateRouteCommand({
      ApiId,
      RouteKey,
      Target: `integrations/${IntegrationId}`,
    }),
  );
}

await apiGateway.createStage(
  new CreateStageCommand({ ApiId, StageName: "dev", AutoDeploy: true }),
);
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "chat",
    StatementId: "api-gateway-invoke",
    Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com",
    SourceArn: `${apiArn}/*`,
  }),
);

const http = new SimAwsHttp({ simAws });
const sender = await http.connectWebSocket(`${ApiEndpoint}/dev`);
const reader = await http.connectWebSocket(`${ApiEndpoint}/dev`);

await sender.send("hello everyone");

console.log(sender.messages); // ["sent"]
console.log(reader.messages); // ["hello everyone"]
