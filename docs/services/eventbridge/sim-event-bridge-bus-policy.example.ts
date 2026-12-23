/**
 * One Account putting an event on another Account's bus.
 */

import {
  CreateEventBusCommand,
  PutEventsCommand,
  PutPermissionCommand,
} from "@aws-sdk/client-eventbridge";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const audit = simAws.account("222222222222").region("us-east-1").eventBridge();

const bus = await audit.createEventBus(
  new CreateEventBusCommand({ Name: "audit" }),
);

await audit.putPermission(
  new PutPermissionCommand({
    EventBusName: "audit",
    StatementId: "orders-account",
    Action: "events:PutEvents",
    Principal: "111111111111",
  }),
);

await simAws
  .account("111111111111")
  .region("us-east-1")
  .eventBridge()
  .putEvents(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: bus.EventBusArn,
          Source: "orders.service",
          DetailType: "OrderPlaced",
          Detail: JSON.stringify({ orderId: "order-1" }),
        },
      ],
    }),
  );

console.log(audit.eventsOn("audit")[0]?.account); // "111111111111"
