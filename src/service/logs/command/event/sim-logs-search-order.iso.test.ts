import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  FilterLogEventsCommand,
  PutLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import type { SimLogs } from "../../sim-logs.js";

/** A log group holding three events, a second apart. */
async function logsWithThree(
  logGroupName: string,
  startTime: number,
): Promise<SimLogs> {
  const logs = new SimAws().logs();
  const logStreamName = faker.string.uuid();

  await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
  await logs.createLogStream(
    new CreateLogStreamCommand({ logGroupName, logStreamName }),
  );
  await logs.putLogEvents(
    new PutLogEventsCommand({
      logGroupName,
      logStreamName,
      logEvents: ["one", "two", "three"].map((message, index) => ({
        message,
        timestamp: startTime + index * 1000,
      })),
    }),
  );

  return logs;
}

describe("simLogsSearchOrder", () => {
  it("answers newest first when asked not to start from the head", async () => {
    // Given a log group holding three events.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const startTime = Date.now();
    const logs = await logsWithThree(logGroupName, startTime);

    // When a search asks for the newest two.
    const found = await logs.filterLogEvents(
      new FilterLogEventsCommand({
        logGroupName,
        startTime,
        startFromHead: false,
        limit: 2,
      }),
    );

    // Then they come newest first, and no searched streams are reported.
    assertArrayEquals(
      found.events?.map((event) => event.message),
      ["three", "two"],
    );
    assertArrayEmpty(found.searchedLogStreams);
  });

  it("refuses newest first without a recent start time", async () => {
    // Given a log group holding three events.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const logs = await logsWithThree(logGroupName, Date.now());

    // When a search leaves startTime out.
    const error = await assertThrowsErrorAsync(
      async () =>
        await logs.filterLogEvents(
          new FilterLogEventsCommand({ logGroupName, startFromHead: false }),
        ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, "2024-01-01");
  });

  it("refuses more than 100 stream names", async () => {
    // Given a log group.
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const logs = await logsWithThree(logGroupName, Date.now());

    // When a search names 101 streams.
    const error = await assertThrowsErrorAsync(
      async () =>
        await logs.filterLogEvents(
          new FilterLogEventsCommand({
            logGroupName,
            logStreamNames: Array.from({ length: 101 }, () =>
              faker.string.uuid(),
            ),
          }),
        ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, "less than or equal to 100");
  });
});
