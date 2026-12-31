import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import { assertArrayEmpty, assertArrayEquals } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  createMeasuredQueue,
  notVisibleMetric,
  oldestMetric,
  queueMinutes,
  receiveOne,
  redriveAfterOneReceive,
  sendOne,
  simAwsAtMetricsStart,
  visibleMetric,
} from "../../../../test/sqs/queue-metrics-fixture.js";

describe("the AWS/SQS levels a queue reports every minute", () => {
  it("reports the messages waiting in each minute that has ended", async () => {
    // Given a queue sent a message in its first minute and two in its third.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws);

    await simAws.clock().advanceBy({ seconds: 20 });
    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ minutes: 2 });
    await sendOne(simAws, url);
    await sendOne(simAws, url);

    // When the metric is read part of the way through the fourth minute.
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then each finished minute has the depth it ended with, and the minute
    // still running has nothing.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=1",
      "09:01=1",
      "09:02=3",
    ]);
  });

  it("reports zero for an active queue holding nothing", async () => {
    // Given a queue nothing has been sent to.
    const simAws = await simAwsAtMetricsStart();

    await createMeasuredQueue(simAws);

    // When two minutes pass.
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then its visible messages are a zero, and the metrics with nothing to
    // count are left out, as AWS documents.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=0",
    ]);
    assertArrayEmpty(await queueMinutes(simAws, notVisibleMetric));
    assertArrayEmpty(await queueMinutes(simAws, oldestMetric));
  });

  it("counts a received message as not visible until its timeout lapses", async () => {
    // Given a message received under a two minute visibility timeout.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws, "orders", {
      VisibilityTimeout: "150",
    });

    await sendOne(simAws, url);
    await receiveOne(simAws, url);

    // When four minutes pass without the queue being touched.
    await simAws.clock().advanceBy({ minutes: 4 });

    // Then it moved from one metric to the other when the timeout lapsed.
    assertArrayEquals(await queueMinutes(simAws, notVisibleMetric), [
      "09:00=1",
      "09:01=1",
    ]);
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=0",
      "09:02=1",
      "09:03=1",
    ]);
  });

  it("follows a visibility timeout changed part of the way through", async () => {
    // Given a message received for ten minutes.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws, "orders", {
      VisibilityTimeout: "600",
    });

    await sendOne(simAws, url);

    const ReceiptHandle = await receiveOne(simAws, url);

    // When the consumer gives it back after two.
    await simAws.clock().advanceBy({ minutes: 2 });
    await simAws.sqs().changeMessageVisibility(
      new ChangeMessageVisibilityCommand({
        QueueUrl: url,
        ReceiptHandle,
        VisibilityTimeout: 0,
      }),
    );
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the minutes before the change keep what they had.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=0",
      "09:02=1",
    ]);
  });

  it("leaves a delayed message out of the visible ones", async () => {
    // Given a message sent to a queue with a delay of ninety seconds.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws, "orders", {
      DelaySeconds: "90",
    });

    await sendOne(simAws, url);

    // When the delay runs out.
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then it counts as visible from then, and never as in flight.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=1",
    ]);
    assertArrayEmpty(await queueMinutes(simAws, notVisibleMetric));
  });

  it("ages the oldest message, in seconds", async () => {
    // Given two messages sent a minute apart.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws);

    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ minutes: 1 });
    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ minutes: 1 });

    // When the older one is deleted.
    const ReceiptHandle = await receiveOne(simAws, url);

    await simAws
      .sqs()
      .deleteMessage(
        new DeleteMessageCommand({ QueueUrl: url, ReceiptHandle }),
      );
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the age falls back to the one left.
    assertArrayEquals(await queueMinutes(simAws, oldestMetric), [
      "09:00=60",
      "09:01=120",
      "09:02=120",
    ]);
  });

  it.each([
    { queueName: "orders", expected: [] },
    { queueName: "orders.fifo", expected: ["09:00=60"] },
  ])(
    "ages a message received three times only on a FIFO queue ($queueName)",
    async ({ queueName, expected }) => {
      // Given a queue handing the same message out every time it is asked.
      const simAws = await simAwsAtMetricsStart();
      const isFifo = queueName.endsWith(".fifo");
      const url = await createMeasuredQueue(simAws, queueName, {
        VisibilityTimeout: "0",
        ...(isFifo && { FifoQueue: "true" }),
      });

      await simAws.sqs().sendMessage(
        new SendMessageCommand({
          QueueUrl: url,
          MessageBody: "order",
          ...(isFifo && {
            MessageGroupId: "group",
            MessageDeduplicationId: "order",
          }),
        }),
      );

      // When it is received three times and never deleted.
      await receiveOne(simAws, url);
      await receiveOne(simAws, url);
      await receiveOne(simAws, url);
      await simAws.clock().advanceBy({ minutes: 1 });

      // Then a standard queue has put it to the back and left it out.
      assertArrayEquals(
        await queueMinutes(simAws, oldestMetric, queueName),
        expected,
      );
      assertArrayEquals(await queueMinutes(simAws, visibleMetric, queueName), [
        "09:00=1",
      ]);
    },
  );

  it("places a move to a dead-letter queue in the minute it happened", async () => {
    // Given a message received the one time its redrive policy allows.
    const simAws = await simAwsAtMetricsStart();

    await createMeasuredQueue(simAws, "orders-dlq");

    const url = await createMeasuredQueue(simAws, "orders", {
      VisibilityTimeout: "90",
      ...redriveAfterOneReceive(simAws, "orders-dlq"),
    });

    await sendOne(simAws, url);
    await receiveOne(simAws, url);

    // When nothing looks at either queue until long after the timeout.
    await simAws.clock().advanceBy({ minutes: 4 });

    // Then the depth rises where the timeout lapsed, and the age runs from the
    // move, as AWS documents for a dead-letter queue.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric, "orders-dlq"), [
      "09:00=0",
      "09:01=1",
      "09:02=1",
      "09:03=1",
    ]);
    assertArrayEquals(await queueMinutes(simAws, oldestMetric, "orders-dlq"), [
      "09:01=30",
      "09:02=90",
      "09:03=150",
    ]);
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=0",
      "09:02=0",
      "09:03=0",
    ]);
  });
});
