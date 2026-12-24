/**
 * A rule handing a function two fields of the event.
 */

import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const scope = `${simAws.defaultRegionName}:${simAws.defaultAccountId}`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "notify",
    Role: `arn:aws:iam::${simAws.defaultAccountId}:role/NotifyRole`,
    Code: {
      ZipFile: makeLambdaZipFileInput((event: unknown) => {
        console.log(event); // { order: "order-1", text: "Order order-1 is placed" }
      }),
    },
  }),
);

await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "notify",
    StatementId: "events",
    Action: "lambda:InvokeFunction",
    Principal: "events.amazonaws.com",
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "orders",
    EventPattern: JSON.stringify({ source: ["orders.service"] }),
  }),
);

await simAws.eventBridge().putTargets(
  new PutTargetsCommand({
    Rule: "orders",
    Targets: [
      {
        Id: "notify",
        Arn: `arn:aws:lambda:${scope}:function:notify`,
        InputTransformer: {
          InputPathsMap: { id: "$.detail.orderId", state: "$.detail.state" },
          InputTemplate: '{"order": <id>, "text": "Order <id> is <state>"}',
        },
      },
    ],
  }),
);

await simAws.eventBridge().putEvents(
  new PutEventsCommand({
    Entries: [
      {
        Source: "orders.service",
        DetailType: "OrderChanged",
        Detail: JSON.stringify({ orderId: "order-1", state: "placed" }),
      },
    ],
  }),
);

await simAws.backgroundTasksComplete();
