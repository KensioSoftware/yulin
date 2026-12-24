/**
 * Publishing to a FIFO topic, and publishing the same message again.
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

const { TopicArn } = await sns.createTopic(
  new CreateTopicCommand({
    Name: "orders.fifo",
    Attributes: { FifoTopic: "true", ContentBasedDeduplication: "true" },
  }),
);

const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:fulfilment.fifo`;

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "fulfilment.fifo",
    Attributes: {
      FifoQueue: "true",
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "sns.amazonaws.com" },
            Action: "sqs:SendMessage",
            Resource: queueArn,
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
    Endpoint: queueArn,
    Attributes: { RawMessageDelivery: "true" },
  }),
);

// The second "placed" is a duplicate. It is accepted and never delivered.
for (const Message of ["placed", "paid", "placed"]) {
  await sns.publish(
    new PublishCommand({ TopicArn, Message, MessageGroupId: "order-1" }),
  );
}
await simAws.backgroundTasksComplete();

const { Messages } = await sqs.receiveMessage(
  new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10 }),
);

console.log(Messages?.map((message) => message.Body)); // ["placed", "paid"]
