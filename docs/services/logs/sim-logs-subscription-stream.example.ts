/**
 * Delivering log events to a simulated Kinesis stream.
 */

import { gunzipSync } from "node:zlib";

import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutSubscriptionFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreateStreamCommand,
  GetRecordsCommand,
  GetShardIteratorCommand,
} from "@aws-sdk/client-kinesis";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";
const logStreamName = "web-1";
const streamArn = `arn:aws:kinesis:${simAws.defaultRegionName}:${simAws.defaultAccountId}:stream/order-logs`;

await simAws
  .kinesis()
  .createStream(
    new CreateStreamCommand({ StreamName: "order-logs", ShardCount: 1 }),
  );

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "LogsToKinesis",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "logs.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "LogsToKinesis",
    PolicyName: "PutRecords",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "kinesis:PutRecord",
        Resource: streamArn,
      },
    }),
  }),
);

await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));
await simAws.logs().putSubscriptionFilter(
  new PutSubscriptionFilterCommand({
    logGroupName,
    filterName: "to-kinesis",
    filterPattern: "",
    destinationArn: streamArn,
    roleArn: Role.Arn,
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [{ timestamp: simAws.now().getTime(), message: "order placed" }],
  }),
);
await simAws.backgroundTasksComplete();

const { ShardIterator } = await simAws.kinesis().getShardIterator(
  new GetShardIteratorCommand({
    StreamName: "order-logs",
    ShardId: "shardId-000000000000",
    ShardIteratorType: "TRIM_HORIZON",
  }),
);
const { Records } = await simAws
  .kinesis()
  .getRecords(new GetRecordsCommand({ ShardIterator }));

// The record holds gzipped JSON, with no base64 around it.
for (const record of Records) {
  console.log(gunzipSync(record.Data).toString());
}
