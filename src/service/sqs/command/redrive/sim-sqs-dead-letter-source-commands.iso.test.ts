import {
  CreateQueueCommand,
  ListDeadLetterSourceQueuesCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEquals,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsWithDeadLetterQueue,
  simAwsWithQueue,
} from "../../../../../test/sqs/queue-fixture.js";

describe("SQS ListDeadLetterSourceQueues", () => {
  it("lists the queues that redrive to a dead-letter queue, a page at a time", async () => {
    // Given two queues sharing one dead-letter queue.
    const { simAws, queueUrl, deadLetterQueueUrl, deadLetterQueueArn } =
      await simAwsWithDeadLetterQueue(3);
    const returns = await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "returns",
        Attributes: {
          RedrivePolicy: JSON.stringify({
            deadLetterTargetArn: deadLetterQueueArn,
            maxReceiveCount: 3,
          }),
        },
      }),
    );
    assertNonNullable(returns.QueueUrl);

    // When its source queues are listed one at a time.
    const first = await simAws.sqs().listDeadLetterSourceQueues(
      new ListDeadLetterSourceQueuesCommand({
        QueueUrl: deadLetterQueueUrl,
        MaxResults: 1,
      }),
    );
    const second = await simAws.sqs().listDeadLetterSourceQueues(
      new ListDeadLetterSourceQueuesCommand({
        QueueUrl: deadLetterQueueUrl,
        MaxResults: 1,
        NextToken: first.NextToken,
      }),
    );

    // Then the two pages name both, and only them.
    assertArrayEquals(
      [...(first.queueUrls ?? []), ...(second.queueUrls ?? [])],
      [queueUrl, returns.QueueUrl],
    );
    assertUndefined(second.NextToken);
  });

  it("lists none for a queue nothing redrives to", async () => {
    // Given a queue on its own.
    const { simAws, queueUrl } = await simAwsWithQueue();

    // When its source queues are listed.
    const listed = await simAws
      .sqs()
      .listDeadLetterSourceQueues(
        new ListDeadLetterSourceQueuesCommand({ QueueUrl: queueUrl }),
      );

    // Then there are none.
    assertArrayEquals(listed.queueUrls ?? [], []);
  });
});
