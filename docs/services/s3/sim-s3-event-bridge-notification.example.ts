/**
 * Object events reaching a simulated EventBridge event bus.
 */

import { PutRuleCommand } from "@aws-sdk/client-eventbridge";
import {
  CreateBucketCommand,
  PutBucketNotificationConfigurationCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.s3().createBucket(new CreateBucketCommand({ Bucket: "uploads" }));
await simAws.s3().putBucketNotificationConfiguration(
  new PutBucketNotificationConfigurationCommand({
    Bucket: "uploads",
    NotificationConfiguration: { EventBridgeConfiguration: {} },
  }),
);

await simAws.eventBridge().putRule(
  new PutRuleCommand({
    Name: "jpeg-uploads",
    EventPattern: JSON.stringify({
      source: ["aws.s3"],
      "detail-type": ["Object Created"],
      detail: {
        bucket: { name: ["uploads"] },
        object: { key: [{ suffix: ".jpg" }] },
      },
    }),
  }),
);

await simAws.s3().putObject(
  new PutObjectCommand({
    Bucket: "uploads",
    Key: "raw/red flower.jpg",
    Body: "flower picture",
  }),
);
await simAws.backgroundTasksComplete();

const [receipt] = simAws.eventBridge().receiptsOn("default");
console.log(receipt?.event.detailType); // "Object Created"
console.log(receipt?.matchedRuleNames); // ["jpeg-uploads"]
