import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  GetLogEventsCommand,
  PutLogEventsCommand,
  PutMetricFilterCommand,
  PutRetentionPolicyCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import type { SimPutLogEventsCommandOutput } from "../command/event/event.command.js";

const logStreamName = "worker";
const hour = 60 * 60 * 1000;
const day = 24 * hour;

async function simWithStream(logGroupName: string): Promise<SimAws> {
  const simAws = new SimAws();

  await simAws.clock().setTo(faker.date.recent());
  await simAws
    .logs()
    .createLogGroup(new CreateLogGroupCommand({ logGroupName }));
  await simAws
    .logs()
    .createLogStream(
      new CreateLogStreamCommand({ logGroupName, logStreamName }),
    );

  return simAws;
}

/** Write one event at each offset from the simulated time. */
async function putAt(
  simAws: SimAws,
  logGroupName: string,
  offsets: readonly number[],
): Promise<SimPutLogEventsCommandOutput> {
  const now = simAws.now().getTime();

  return await simAws.logs().putLogEvents(
    new PutLogEventsCommand({
      logGroupName,
      logStreamName,
      logEvents: offsets.map((offset) => ({
        timestamp: now + offset,
        message: `ERROR ${String(offset)}`,
      })),
    }),
  );
}

async function storedMessages(
  simAws: SimAws,
  logGroupName: string,
): Promise<readonly (string | undefined)[]> {
  const read = await simAws
    .logs()
    .getLogEvents(new GetLogEventsCommand({ logGroupName, logStreamName }));

  return (read.events ?? []).map((event) => event.message);
}

describe("SimLogsAcceptedEvents", () => {
  it("drops events over two hours ahead and says where they start", async () => {
    // Given a stream.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    // When a batch runs on past two hours from now.
    const { rejectedLogEventsInfo } = await putAt(simAws, logGroupName, [
      0,
      2 * hour,
      2 * hour + 1,
    ]);

    // Then the events up to two hours are written, and the index is the first
    // one that was not.
    assertIdentical(rejectedLogEventsInfo?.tooNewLogEventStartIndex, 2);
    assertUndefined(rejectedLogEventsInfo.tooOldLogEventEndIndex);
    assertArrayEquals(await storedMessages(simAws, logGroupName), [
      "ERROR 0",
      `ERROR ${String(2 * hour)}`,
    ]);
  });

  it("drops events over 14 days old and says where they end", async () => {
    // Given a stream in a group that keeps events forever.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    // When a batch starts a millisecond before 14 days ago.
    const { rejectedLogEventsInfo } = await putAt(simAws, logGroupName, [
      -14 * day - 1,
      -14 * day,
    ]);

    // Then only the older one is dropped.
    assertIdentical(rejectedLogEventsInfo?.tooOldLogEventEndIndex, 1);
    assertUndefined(rejectedLogEventsInfo.expiredLogEventEndIndex);
    assertUndefined(rejectedLogEventsInfo.tooNewLogEventStartIndex);
    assertArrayEquals(await storedMessages(simAws, logGroupName), [
      `ERROR ${String(-14 * day)}`,
    ]);
  });

  it("drops events older than the group's retention", async () => {
    // Given a stream in a group that keeps events for three days.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    await simAws
      .logs()
      .putRetentionPolicy(
        new PutRetentionPolicyCommand({ logGroupName, retentionInDays: 3 }),
      );

    // When a batch straddles three days ago.
    const { rejectedLogEventsInfo } = await putAt(simAws, logGroupName, [
      -3 * day - hour,
      -3 * day + hour,
    ]);

    // Then the expired one is reported apart from the 14 day limit.
    assertIdentical(rejectedLogEventsInfo?.expiredLogEventEndIndex, 1);
    assertUndefined(rejectedLogEventsInfo.tooOldLogEventEndIndex);
  });

  it("keeps a dropped event from the metric filters", async () => {
    // Given a group counting errors.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    await simAws.logs().putMetricFilter(
      new PutMetricFilterCommand({
        logGroupName,
        filterName: "errors",
        filterPattern: "ERROR",
        metricTransformations: [
          {
            metricNamespace: "Orders",
            metricName: "Errors",
            metricValue: "1",
          },
        ],
      }),
    );

    // When every event of a batch is dropped.
    await putAt(simAws, logGroupName, [-20 * day]);
    await simAws.backgroundTasksComplete();

    // Then nothing is stored and nothing is counted.
    const now = simAws.now().getTime();
    const statistics = await simAws.cloudWatch().getMetricStatistics(
      new GetMetricStatisticsCommand({
        Namespace: "Orders",
        MetricName: "Errors",
        StartTime: new Date(now - 21 * day),
        EndTime: new Date(now + hour),
        Period: 24 * 60 * 60,
        Statistics: ["Sum"],
      }),
    );

    assertArrayEmpty(await storedMessages(simAws, logGroupName));
    assertArrayEmpty(statistics.Datapoints);
  });

  it("leaves dropped events out of the span of a batch", async () => {
    // Given a stream in a group that keeps events forever.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    // When a batch has an event for now between two that are dropped.
    const { rejectedLogEventsInfo } = await putAt(simAws, logGroupName, [
      -15 * day,
      0,
      2 * day,
    ]);

    // Then the event for now is written, days apart as the others are.
    assertIdentical(rejectedLogEventsInfo?.tooOldLogEventEndIndex, 1);
    assertIdentical(rejectedLogEventsInfo.tooNewLogEventStartIndex, 2);
    assertArrayEquals(await storedMessages(simAws, logGroupName), ["ERROR 0"]);
  });

  it("refuses a batch spanning more than a day", async () => {
    // Given a stream.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    // When a batch covers a day exactly, and then a millisecond more.
    const { rejectedLogEventsInfo } = await putAt(simAws, logGroupName, [
      -day,
      0,
    ]);
    const error = await assertThrowsErrorAsync(
      async () => await putAt(simAws, logGroupName, [-day - 1, 0]),
    );

    // Then the day is taken whole and the longer one is refused whole.
    assertUndefined(rejectedLogEventsInfo);
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, "24 hours");
  });
});
