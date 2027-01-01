import {
  DescribeAlarmHistoryCommand,
  DescribeAlarmsCommand,
  PutMetricAlarmCommand,
} from "@aws-sdk/client-cloudwatch";
import { DeleteMessageCommand } from "@aws-sdk/client-sqs";
import { assertArrayEquals, assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  createMeasuredQueue,
  receiveOne,
  redriveAfterOneReceive,
  sendOne,
  simAwsAtMetricsStart,
} from "../../../../test/sqs/queue-metrics-fixture.js";
import type { SimAws } from "../../aws/sim-aws.js";

describe("an alarm over the AWS/SQS depth of a dead-letter queue", () => {
  const alarmName = "OrdersDeadLettered";

  /**
   * A simulation at 09:00 with a queue redriving after one receive, and an
   * alarm on its dead-letter queue holding anything.
   */
  async function simAwsWithAlarm(): Promise<{
    simAws: SimAws;
    source: string;
    deadLetter: string;
  }> {
    const simAws = await simAwsAtMetricsStart();
    const deadLetter = await createMeasuredQueue(simAws, "orders-dlq");
    const source = await createMeasuredQueue(
      simAws,
      "orders",
      redriveAfterOneReceive(simAws, "orders-dlq"),
    );

    await simAws.cloudWatch().putMetricAlarm(
      new PutMetricAlarmCommand({
        AlarmName: alarmName,
        Namespace: "AWS/SQS",
        MetricName: "ApproximateNumberOfMessagesVisible",
        Dimensions: [{ Name: "QueueName", Value: "orders-dlq" }],
        Statistic: "Maximum",
        Period: 60,
        EvaluationPeriods: 1,
        Threshold: 0,
        ComparisonOperator: "GreaterThanThreshold",
      }),
    );

    return { simAws, source, deadLetter };
  }

  async function alarmState(simAws: SimAws): Promise<string | undefined> {
    const { MetricAlarms } = await simAws
      .cloudWatch()
      .describeAlarms(new DescribeAlarmsCommand({ AlarmNames: [alarmName] }));

    return MetricAlarms?.at(0)?.StateValue;
  }

  it("fires once a message is given up on, and recovers once it is dealt with", async () => {
    // Given an alarm that has seen the dead-letter queue empty.
    const { simAws, source, deadLetter } = await simAwsWithAlarm();

    await simAws.clock().advanceBy({ minutes: 2 });
    assertIdentical(await alarmState(simAws), "OK");

    // When a consumer takes a message and never deletes it.
    await sendOne(simAws, source);
    await receiveOne(simAws, source);
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the alarm fired on a depth nothing published by hand.
    assertIdentical(await alarmState(simAws), "ALARM");

    // When the message is taken off the dead-letter queue.
    const ReceiptHandle = await receiveOne(simAws, deadLetter);

    await simAws.sqs().deleteMessage(
      new DeleteMessageCommand({
        QueueUrl: deadLetter,
        ReceiptHandle,
      }),
    );
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the empty queue brought it back.
    assertIdentical(await alarmState(simAws), "OK");
  });

  it("stays in alarm for days over an idle queue still holding the message", async () => {
    // Given a dead-letter queue holding a message.
    const { simAws, deadLetter } = await simAwsWithAlarm();

    await sendOne(simAws, deadLetter);

    // When three days pass without anything touching it.
    await simAws.clock().advanceBy({ days: 3 });

    // Then the alarm changed state once and never flapped.
    const { AlarmHistoryItems } = await simAws
      .cloudWatch()
      .describeAlarmHistory(
        new DescribeAlarmHistoryCommand({
          AlarmName: alarmName,
          HistoryItemType: "StateUpdate",
        }),
      );

    assertIdentical(await alarmState(simAws), "ALARM");
    assertArrayEquals(
      AlarmHistoryItems?.map((item) => item.HistorySummary) ?? [],
      ["Alarm updated from INSUFFICIENT_DATA to ALARM"],
    );
  });
});
