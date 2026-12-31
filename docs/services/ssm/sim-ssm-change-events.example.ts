/**
 * Seeing the event a simulated parameter change puts on the default bus.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);
await simAws.backgroundTasksComplete();

const [event] = simAws.eventBridge().eventsOn("default");

console.log(event?.source); // "aws.ssm"
console.log(event?.detailType); // "Parameter Store Change"
console.log(event?.detail["operation"]); // "Create"
console.log(event?.detail["name"]); // "/myapp/prod/db-host"
