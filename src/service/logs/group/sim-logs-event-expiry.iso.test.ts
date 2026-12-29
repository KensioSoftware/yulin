import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  FilterLogEventsCommand,
  GetLogEventsCommand,
  PutLogEventsCommand,
  PutRetentionPolicyCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";

const logStreamName = "worker";

/**
 * A stopped simulation with a log group keeping its events for some days.
 */
async function simWithRetention(
  logGroupName: string,
  retentionInDays: number,
): Promise<SimAws> {
  const simAws = new SimAws();
  const logs = simAws.logs();

  await simAws.clock().setTo(faker.date.recent());
  await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
  await logs.createLogStream(
    new CreateLogStreamCommand({ logGroupName, logStreamName }),
  );
  await logs.putRetentionPolicy(
    new PutRetentionPolicyCommand({ logGroupName, retentionInDays }),
  );

  return simAws;
}

async function writeNow(
  simAws: SimAws,
  logGroupName: string,
  message: string,
): Promise<void> {
  await simAws.logs().putLogEvents(
    new PutLogEventsCommand({
      logGroupName,
      logStreamName,
      logEvents: [{ timestamp: simAws.now().getTime(), message }],
    }),
  );
}

async function messages(
  simAws: SimAws,
  logGroupName: string,
): Promise<readonly (string | undefined)[]> {
  const found = await simAws
    .logs()
    .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

  return (found.events ?? []).map((event) => event.message);
}

describe("SimLogsEventExpiry", () => {
  it("expires an event once it is older than the group's retention", async () => {
    // Given a group keeping events a week, with two written a day apart.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithRetention(logGroupName, 7);

    await writeNow(simAws, logGroupName, "first");
    await simAws.clock().advanceBy({ days: 1 });
    await writeNow(simAws, logGroupName, "second");

    // When the first event is exactly a week old.
    await simAws.clock().advanceBy({ days: 6 });

    // Then both are still there.
    assertArrayEquals(await messages(simAws, logGroupName), [
      "first",
      "second",
    ]);

    // When a millisecond more goes by.
    await simAws.clock().advanceBy({ milliseconds: 1 });

    // Then the first has gone, from a search and from the stream itself.
    const read = await simAws
      .logs()
      .getLogEvents(new GetLogEventsCommand({ logGroupName, logStreamName }));

    assertArrayEquals(await messages(simAws, logGroupName), ["second"]);
    assertArrayEquals(
      read.events?.map((event) => event.message),
      ["second"],
    );
  });

  it("stops counting an expired event in what the group reports", async () => {
    // Given a group holding one event.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithRetention(logGroupName, 1);

    await writeNow(simAws, logGroupName, faker.lorem.sentence());

    // When the event expires.
    await simAws.clock().advanceBy({ days: 2 });

    // Then the group stores nothing, and the empty stream is still listed.
    const { logGroups } = await simAws
      .logs()
      .describeLogGroups(new DescribeLogGroupsCommand({}));
    const { logStreams = [] } = await simAws
      .logs()
      .describeLogStreams(new DescribeLogStreamsCommand({ logGroupName }));

    assertIdentical(logGroups?.at(0)?.storedBytes, 0);
    assertIdentical(logStreams.at(0)?.logStreamName, logStreamName);
    assertUndefined(logStreams.at(0)?.firstEventTimestamp);
  });

  it("brings nothing back when the retention is lengthened", async () => {
    // Given a group with an event that has expired unread.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithRetention(logGroupName, 1);

    await writeNow(simAws, logGroupName, faker.lorem.sentence());
    await simAws.clock().advanceBy({ days: 2 });

    // When the group is told to keep events for a month.
    await simAws
      .logs()
      .putRetentionPolicy(
        new PutRetentionPolicyCommand({ logGroupName, retentionInDays: 30 }),
      );

    // Then the event stays gone.
    assertArrayEmpty(await messages(simAws, logGroupName));
  });
});
