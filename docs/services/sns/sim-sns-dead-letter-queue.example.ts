/**
 * Keeping a message whose subscribed queue has gone.
 */

import {
  CreateTopicCommand,
  PublishCommand,
  SubscribeCommand,
} from "@aws-sdk/client-sns";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sns = simAws.sns();
const sqs = simAws.sqs();
const queueArnPrefix = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}`;

const { TopicArn } = await sns.createTopic(
  new CreateTopicCommand({ Name: "orders" }),
);

// The dead-letter queue has to admit SNS, as any subscribed queue does.
const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "undelivered-orders",
    Attributes: {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "sns.amazonaws.com" },
            Action: "sqs:SendMessage",
            Resource: `${queueArnPrefix}:undelivered-orders`,
            Condition: { ArnLike: { "aws:SourceArn": TopicArn } },
          },
        ],
      }),
    },
  }),
);

await sns.subscribe(
  new SubscribeCommand({
    TopicArn,
    Protocol: "sqs",
    Endpoint: `${queueArnPrefix}:absent-queue`,
    Attributes: {
      RawMessageDelivery: "true",
      RedrivePolicy: JSON.stringify({
        deadLetterTargetArn: `${queueArnPrefix}:undelivered-orders`,
      }),
    },
  }),
);

await sns.publish(new PublishCommand({ TopicArn, Message: "order-1" }));
await simAws.backgroundTasksComplete();

const { Messages } = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl }),
);

console.log(Messages?.[0]?.Body); // "order-1"
