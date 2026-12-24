import {
  AddPermissionCommand,
  CancelMessageMoveTaskCommand,
  ChangeMessageVisibilityBatchCommand,
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ListDeadLetterSourceQueuesCommand,
  ListMessageMoveTasksCommand,
  RemovePermissionCommand,
  SQSClient,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimSdk } from "../../../sdk/index.js";

describe("SQS SDK interception of queue administration", () => {
  it("routes the dead-letter queue and permission Commands", async () => {
    // Given an intercepted client, with one queue redriving to another.
    using simSdk = new SimSdk();
    simSdk.intercept(SQSClient);
    const client = new SQSClient({ region: "eu-west-2" });
    const deadLetter = await client.send(
      new CreateQueueCommand({ QueueName: "orders-dlq" }),
    );
    const read = await client.send(
      new GetQueueAttributesCommand({
        QueueUrl: deadLetter.QueueUrl,
        AttributeNames: ["QueueArn"],
      }),
    );
    const deadLetterArn = read.Attributes?.QueueArn;
    const queue = await client.send(
      new CreateQueueCommand({
        QueueName: "orders",
        Attributes: {
          RedrivePolicy: JSON.stringify({
            deadLetterTargetArn: deadLetterArn,
            maxReceiveCount: 3,
          }),
        },
      }),
    );
    assertNonNullable(queue.QueueUrl);

    // When each operation is used through the client.
    const sources = await client.send(
      new ListDeadLetterSourceQueuesCommand({ QueueUrl: deadLetter.QueueUrl }),
    );
    const started = await client.send(
      new StartMessageMoveTaskCommand({ SourceArn: deadLetterArn }),
    );
    const tasks = await client.send(
      new ListMessageMoveTasksCommand({ SourceArn: deadLetterArn }),
    );
    const cancelling = await assertThrowsErrorAsync(async () => {
      await simSdk.simAws.backgroundTasksComplete();
      await client.send(
        new CancelMessageMoveTaskCommand({ TaskHandle: started.TaskHandle }),
      );
    });
    const changed = await client.send(
      new ChangeMessageVisibilityBatchCommand({
        QueueUrl: queue.QueueUrl,
        Entries: [{ Id: "1", ReceiptHandle: "nonsense", VisibilityTimeout: 0 }],
      }),
    );
    await client.send(
      new AddPermissionCommand({
        QueueUrl: queue.QueueUrl,
        Label: "partner",
        AWSAccountIds: ["222222222222"],
        Actions: ["SendMessage"],
      }),
    );
    await client.send(
      new RemovePermissionCommand({
        QueueUrl: queue.QueueUrl,
        Label: "partner",
      }),
    );

    // Then each is answered by simulated SQS.
    const policy = await client.send(
      new GetQueueAttributesCommand({
        QueueUrl: queue.QueueUrl,
        AttributeNames: ["Policy"],
      }),
    );

    assertArrayEquals(sources.queueUrls ?? [], [queue.QueueUrl]);
    assertArrayLength(tasks.Results ?? [], 1);
    assertIdentical(cancelling.name, "UnsupportedOperation");
    assertArrayLength(changed.Failed ?? [], 1);
    assertUndefined(policy.Attributes);
  });
});
