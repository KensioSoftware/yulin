/**
 * Redriving a dead-letter queue once the consumer has been fixed.
 */

import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ListDeadLetterSourceQueuesCommand,
  ListMessageMoveTasksCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl: DeadLetterQueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders-dlq" }),
);
const deadLetter = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({
    QueueUrl: DeadLetterQueueUrl,
    AttributeNames: ["QueueArn"],
  }),
);
const SourceArn = deadLetter.Attributes?.["QueueArn"];

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({
    QueueName: "orders",
    Attributes: {
      RedrivePolicy: JSON.stringify({
        deadLetterTargetArn: SourceArn,
        maxReceiveCount: 1,
      }),
    },
  }),
);

const sources = await sqs.listDeadLetterSourceQueues(
  new ListDeadLetterSourceQueuesCommand({ QueueUrl: DeadLetterQueueUrl }),
);

console.log(sources.queueUrls?.length); // 1

// The message is received once, never deleted, and given up on.
await sqs.sendMessage(
  new SendMessageCommand({ QueueUrl, MessageBody: "order-1" }),
);
await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));
await simAws.clock().advanceBy({ seconds: 31 });

await sqs.startMessageMoveTask(new StartMessageMoveTaskCommand({ SourceArn }));
await simAws.backgroundTasksComplete();

const tasks = await sqs.listMessageMoveTasks(
  new ListMessageMoveTasksCommand({ SourceArn }),
);

console.log(tasks.Results?.[0]?.Status); // "COMPLETED"
console.log(tasks.Results?.[0]?.ApproximateNumberOfMessagesMoved); // 1

const back = await sqs.receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

console.log(back.Messages?.[0]?.Body); // "order-1"
