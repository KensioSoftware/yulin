import { ListMetricsCommand } from "@aws-sdk/client-cloudwatch";
import {
  DeleteQueueCommand,
  GetQueueUrlCommand,
  PurgeQueueCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  createMeasuredQueue,
  metricsStartedAt,
  queueMinutes,
  sendOne,
  simAwsAtMetricsStart,
  visibleMetric,
} from "../../../../test/sqs/queue-metrics-fixture.js";

describe("when a queue's AWS/SQS levels are reported", () => {
  it("stops six hours after the last request to an empty queue", async () => {
    // Given a queue purged an hour after it was sent a message.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws);

    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ hours: 1 });
    await simAws.sqs().purgeQueue(new PurgeQueueCommand({ QueueUrl: url }));

    // When the rest of the day passes and a request then names it.
    await simAws.clock().advanceBy({ hours: 12 });

    const idle = await queueMinutes(simAws, visibleMetric);

    await simAws
      .sqs()
      .getQueueUrl(new GetQueueUrlCommand({ QueueName: "orders" }));
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then it was sampled up to 16:00, and again once it was active.
    assertArrayLength(idle, 7 * 60);
    assertIdentical(idle.at(-1), "15:59=0");
    const resumed = await queueMinutes(simAws, visibleMetric);

    assertIdentical(resumed.at(-1), "22:00=0");
    assertArrayLength(resumed, 7 * 60 + 1);
  });

  it("goes on reporting an idle queue until retention drops its message", async () => {
    // Given a queue keeping messages for eight hours.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws, "orders", {
      MessageRetentionPeriod: String(8 * 3600),
    });

    await sendOne(simAws, url);

    // When a day passes without the queue being touched.
    await simAws.clock().advanceBy({ days: 1 });

    // Then the message counts for those hours, and the queue is active for six
    // more after the last minute it held one.
    const reported = await queueMinutes(simAws, visibleMetric);

    assertArrayLength(
      reported.filter((minute) => minute.endsWith("=1")),
      8 * 60 - 1,
    );
    assertIdentical(reported.at(-1), "22:58=0");
  });

  it("keeps the history of a deleted queue apart from one recreated", async () => {
    // Given a queue deleted holding a message.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws);

    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ minutes: 1 });
    await simAws.sqs().deleteQueue(new DeleteQueueCommand({ QueueUrl: url }));

    // When one of the same name is created two minutes later.
    await simAws.clock().advanceBy({ minutes: 2 });
    await createMeasuredQueue(simAws);
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then nothing is reported for the minutes there was no queue.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=1",
      "09:03=0",
    ]);
  });

  it("samples a minute again once the clock is set back before it", async () => {
    // Given an empty queue with three minutes behind it.
    const simAws = await simAwsAtMetricsStart();
    const url = await createMeasuredQueue(simAws);

    await simAws.clock().advanceBy({ minutes: 3 });
    assertArrayLength(await queueMinutes(simAws, visibleMetric), 3);

    // When the clock goes back two of them and a message is sent.
    await simAws.clock().setTo(new Date("2026-08-30T09:01:00.000Z"));
    await sendOne(simAws, url);
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the replayed minute has the new depth.
    assertArrayEquals(await queueMinutes(simAws, visibleMetric), [
      "09:00=0",
      "09:01=1",
    ]);
  });

  it("lists a level once a minute of it has been sampled", async () => {
    // Given a queue created this minute.
    const simAws = await simAwsAtMetricsStart();

    await createMeasuredQueue(simAws);

    const list = async (): Promise<readonly (string | undefined)[]> => {
      const { Metrics } = await simAws.cloudWatch().listMetrics(
        new ListMetricsCommand({
          Namespace: "AWS/SQS",
          RecentlyActive: "PT3H",
        }),
      );

      return Metrics?.map((metric) => metric.MetricName) ?? [];
    };

    assertArrayEmpty(await list());

    // When the minute ends.
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the one level it has a value for is listed, with its datapoint.
    assertArrayEquals(await list(), [visibleMetric]);
    assertIdentical(
      simAws.cloudWatch().allMetrics().at(0)?.datapoints.at(0)?.timestamp,
      metricsStartedAt.getTime(),
    );
  });
});
