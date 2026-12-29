import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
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
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";

const logStreamName = "worker";
const day = 24 * 60 * 60 * 1000;

describe("Paging through log events while they expire", () => {
  async function simWithStream(logGroupName: string): Promise<SimAws> {
    const simAws = new SimAws();
    const logs = simAws.logs();

    await simAws.clock().setTo(faker.date.recent());
    await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
    await logs.putRetentionPolicy(
      new PutRetentionPolicyCommand({ logGroupName, retentionInDays: 1 }),
    );
    await logs.createLogStream(
      new CreateLogStreamCommand({ logGroupName, logStreamName }),
    );

    return simAws;
  }

  /** Write an event a second from expiring, and two that are new. */
  async function putExpiringThenNew(
    simAws: SimAws,
    logGroupName: string,
  ): Promise<void> {
    const now = simAws.now().getTime();

    await simAws.logs().putLogEvents(
      new PutLogEventsCommand({
        logGroupName,
        logStreamName,
        logEvents: [
          { timestamp: now - day + 1000, message: "expiring" },
          { timestamp: now, message: "new" },
          { timestamp: now, message: "newer" },
        ],
      }),
    );
  }

  it("continues a search after the event its token names has gone", async () => {
    // Given a search that has answered with an event about to expire.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    await putExpiringThenNew(simAws, logGroupName);

    const search = { logGroupName, limit: 1 };
    const first = await simAws
      .logs()
      .filterLogEvents(new FilterLogEventsCommand(search));

    // When it expires before the next page is asked for.
    await simAws.clock().advanceBy({ seconds: 2 });

    const second = await simAws
      .logs()
      .filterLogEvents(
        new FilterLogEventsCommand({ ...search, nextToken: first.nextToken }),
      );

    // Then the next page starts at the event after it.
    assertArrayEquals(
      [...(first.events ?? []), ...(second.events ?? [])].map(
        (event) => event.message,
      ),
      ["expiring", "new"],
    );
  });

  it("walks a stream both ways from an event that has gone", async () => {
    // Given a read from the head that has reached an event about to expire.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);

    await putExpiringThenNew(simAws, logGroupName);

    const read = { logGroupName, logStreamName, limit: 1 };
    const first = await simAws
      .logs()
      .getLogEvents(new GetLogEventsCommand({ ...read, startFromHead: true }));

    // When it expires and both tokens are followed.
    await simAws.clock().advanceBy({ seconds: 2 });

    const forward = await simAws.logs().getLogEvents(
      new GetLogEventsCommand({
        ...read,
        nextToken: first.nextForwardToken,
      }),
    );
    const backward = await simAws.logs().getLogEvents(
      new GetLogEventsCommand({
        ...read,
        nextToken: first.nextBackwardToken,
      }),
    );

    // Then the event after it is read, and there is nothing before it.
    assertArrayEquals(
      forward.events?.map((event) => event.message),
      ["new"],
    );
    assertArrayEmpty(backward.events ?? []);
    assertIdentical(backward.nextBackwardToken, first.nextBackwardToken);
  });

  it("reads what arrives after an empty stream was polled", async () => {
    // Given a read of a stream with nothing on it.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const simAws = await simWithStream(logGroupName);
    const read = { logGroupName, logStreamName };
    const empty = await simAws
      .logs()
      .getLogEvents(new GetLogEventsCommand(read));

    // When events are written and its forward token is followed.
    await putExpiringThenNew(simAws, logGroupName);

    const polled = await simAws.logs().getLogEvents(
      new GetLogEventsCommand({
        ...read,
        nextToken: empty.nextForwardToken,
      }),
    );

    // Then all of them are read.
    assertArrayEmpty(empty.events ?? []);
    assertArrayEquals(
      polled.events?.map((event) => event.message),
      ["expiring", "new", "newer"],
    );
  });

  it.each(["1", "nowhere", "f/1", "f/after/nowhere"])(
    "refuses the token %s from both reads",
    async (nextToken) => {
      // Given a stream.
      const logGroupName = `/orders/${faker.string.uuid()}`;
      const simAws = await simWithStream(logGroupName);

      // When each read is sent a token neither issued.
      const searched = await assertThrowsErrorAsync(
        async () =>
          await simAws
            .logs()
            .filterLogEvents(
              new FilterLogEventsCommand({ logGroupName, nextToken }),
            ),
      );
      const read = await assertThrowsErrorAsync(
        async () =>
          await simAws.logs().getLogEvents(
            new GetLogEventsCommand({
              logGroupName,
              logStreamName,
              nextToken,
            }),
          ),
      );

      // Then both are refused.
      assertInstanceOf(searched, SimLogsInvalidParameterException);
      assertInstanceOf(read, SimLogsInvalidParameterException);
    },
  );
});
