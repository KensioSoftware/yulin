/**
 * What a test of the `AWS/SQS` metrics needs around it: a simulation at a known
 * minute, the requests that change a queue, and the metric read back.
 */

import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import { assertNonNullable } from "@kensio/smartass";

import { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimGetMetricStatisticsCommandOutput } from "../../src/service/cloudwatch/command/query/query.command.js";

const dayMilliseconds = 24 * 3_600_000;

/** When every one of these simulations starts. */
export const metricsStartedAt = new Date("2026-08-30T09:00:00.000Z");

export const visibleMetric = "ApproximateNumberOfMessagesVisible";
export const notVisibleMetric = "ApproximateNumberOfMessagesNotVisible";
export const oldestMetric = "ApproximateAgeOfOldestMessage";

/** A simulation with its clock stopped at the start. */
export async function simAwsAtMetricsStart(): Promise<SimAws> {
  const simAws = new SimAws();

  await simAws.clock().setTo(metricsStartedAt);

  return simAws;
}

/** Create a queue and give back its URL. */
export async function createMeasuredQueue(
  simAws: SimAws,
  QueueName = "orders",
  Attributes: Record<string, string> = {},
): Promise<string> {
  const { QueueUrl } = await simAws
    .sqs()
    .createQueue(new CreateQueueCommand({ QueueName, Attributes }));

  assertNonNullable(QueueUrl);

  return QueueUrl;
}

/** The attribute redriving to a queue after a message's first receive. */
export function redriveAfterOneReceive(
  simAws: SimAws,
  deadLetterQueueName: string,
): Record<string, string> {
  return {
    RedrivePolicy: JSON.stringify({
      deadLetterTargetArn: `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:${deadLetterQueueName}`,
      maxReceiveCount: 1,
    }),
  };
}

/** Send one message. */
export async function sendOne(simAws: SimAws, QueueUrl: string): Promise<void> {
  await simAws
    .sqs()
    .sendMessage(new SendMessageCommand({ QueueUrl, MessageBody: "order" }));
}

/** Receive one message and give back its receipt handle. */
export async function receiveOne(
  simAws: SimAws,
  QueueUrl: string,
): Promise<string | undefined> {
  const { Messages } = await simAws
    .sqs()
    .receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

  return Messages?.at(0)?.ReceiptHandle;
}

/** One metric of a queue over the day from the start, a period at a time. */
export async function queueMetric(
  simAws: SimAws,
  metricName: string,
  options: { readonly queueName?: string; readonly period?: number } = {},
): Promise<NonNullable<SimGetMetricStatisticsCommandOutput["Datapoints"]>> {
  const statistics = new GetMetricStatisticsCommand({
    Namespace: "AWS/SQS",
    MetricName: metricName,
    Dimensions: [{ Name: "QueueName", Value: options.queueName ?? "orders" }],
    StartTime: metricsStartedAt,
    EndTime: new Date(metricsStartedAt.getTime() + dayMilliseconds),
    Period: options.period ?? 60,
    Statistics: ["Maximum", "Sum"],
  });
  const { Datapoints } = await simAws
    .cloudWatch()
    .getMetricStatistics(statistics);

  return Datapoints ?? [];
}

/** Each minute a queue reported a level in, as `HH:MM=value`. */
export async function queueMinutes(
  simAws: SimAws,
  metricName: string,
  queueName?: string,
): Promise<readonly string[]> {
  const datapoints = await queueMetric(
    simAws,
    metricName,
    queueName === undefined ? {} : { queueName },
  );

  return datapoints
    .map(({ Timestamp, Maximum }) => {
      assertNonNullable(Timestamp);

      return `${Timestamp.toISOString().slice(11, 16)}=${String(Maximum)}`;
    })
    .toSorted((left, right) => left.localeCompare(right));
}
