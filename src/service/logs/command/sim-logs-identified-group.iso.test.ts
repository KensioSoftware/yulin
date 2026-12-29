import {
  DescribeLogStreamsCommand,
  FilterLogEventsCommand,
  GetLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simLogsGroupName,
  simLogsPutEvent,
  simLogsWithStreams,
} from "../../../../test/logs/log-group-fixture.js";
import {
  SimLogsInvalidParameterException,
  SimLogsResourceNotFoundException,
} from "../error/sim-logs.error.js";
import type { SimLogs } from "../sim-logs.js";

const logStreamName = "worker";

async function logsWithEvent(message: string): Promise<SimLogs> {
  const logs = await simLogsWithStreams([logStreamName]);

  await simLogsPutEvent(logs, logStreamName, 1000, message);

  return logs;
}

async function searchError(
  logs: SimLogs,
  input: { logGroupIdentifier: string; logGroupName?: string },
): Promise<Error> {
  return await assertThrowsErrorAsync(
    async () => await logs.filterLogEvents(new FilterLogEventsCommand(input)),
  );
}

describe("requiredSimLogsIdentifiedGroupName", () => {
  it("reads a group named by its ARN or by its name", async () => {
    // Given a log group holding one event.
    const message = faker.lorem.sentence();
    const logs = await logsWithEvent(message);
    const arn = logs.findLogGroup(simLogsGroupName)?.logGroupArn;

    assertNonNullable(arn);

    // When each read names the group with logGroupIdentifier.
    const found = await logs.filterLogEvents(
      new FilterLogEventsCommand({ logGroupIdentifier: arn }),
    );
    const read = await logs.getLogEvents(
      new GetLogEventsCommand({
        logGroupIdentifier: simLogsGroupName,
        logStreamName,
      }),
    );
    const described = await logs.describeLogStreams(
      new DescribeLogStreamsCommand({ logGroupIdentifier: arn }),
    );

    // Then all three reach it.
    assertIdentical(found.events?.at(0)?.message, message);
    assertIdentical(read.events?.at(0)?.message, message);
    assertArrayLength(described.logStreams, 1);
  });

  it("refuses a name and an identifier together", async () => {
    // Given a log group.
    const logs = await logsWithEvent(faker.lorem.sentence());

    // When a search gives both.
    const error = await searchError(logs, {
      logGroupIdentifier: simLogsGroupName,
      logGroupName: simLogsGroupName,
    });

    // Then neither is preferred.
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, "Only one of");
  });

  it("refuses an ARN ending in a wildcard, or naming no log group", async () => {
    // Given a log group.
    const logs = await logsWithEvent(faker.lorem.sentence());
    const wildcardArn = logs.findLogGroup(simLogsGroupName)?.arn;

    assertNonNullable(wildcardArn);

    // When a search names it by the ARN a policy uses, and by another
    // service's.
    const wildcard = await searchError(logs, {
      logGroupIdentifier: wildcardArn,
    });
    const bucket = await searchError(logs, {
      logGroupIdentifier: "arn:aws:s3:::orders",
    });

    // Then both are invalid.
    assertInstanceOf(wildcard, SimLogsInvalidParameterException);
    assertInstanceOf(bucket, SimLogsInvalidParameterException);
  });

  it("finds no group for an ARN in another account", async () => {
    // Given a log group.
    const logs = await logsWithEvent(faker.lorem.sentence());

    // When a search names the same group somewhere else.
    const error = await searchError(logs, {
      logGroupIdentifier: `arn:aws:logs:eu-west-1:${faker.string.numeric(12)}:log-group:${simLogsGroupName}`,
    });

    // Then it is not found.
    assertInstanceOf(error, SimLogsResourceNotFoundException);
  });
});
