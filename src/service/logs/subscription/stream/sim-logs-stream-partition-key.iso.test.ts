import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertSetSize,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import {
  simLogsSubscribedGroupName as logGroupName,
  simLogsWithTracker,
  simLogsWriteLines,
} from "../../../../../test/logs/subscription-fixture.js";
import {
  simLogsStreamedRecords,
  simLogsSubscriptionRoleFactory,
} from "../../../../../test/logs/subscription-stream-fixture.js";
import { SimSeededRandom } from "../../../../util/random/sim-random.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simKinesisStreamFactory } from "../../../kinesis/stream/sim-kinesis-stream.factory.js";

describe("The partition key of a CloudWatch Logs subscription record", () => {
  /**
   * Put a filter that wants every event on the subscribed group.
   */
  async function subscribe(
    simAws: SimAws,
    destination: {
      readonly destinationArn: string;
      readonly roleArn?: string;
      readonly distribution?: string;
    },
  ): Promise<void> {
    await simAws.logs().putSubscriptionFilter({
      input: {
        logGroupName,
        filterName: "to-stream",
        filterPattern: "",
        ...destination,
      },
    });
  }

  it("spreads records over shards when the distribution is random", async () => {
    // Given a subscription with a random distribution.
    const { simAws } = await simLogsWithTracker();
    const streamName = `orders-${faker.string.uuid()}`;
    const { arn } = await simKinesisStreamFactory.make({ streamName }, simAws);

    await subscribe(simAws, {
      destinationArn: arn,
      roleArn: await simLogsSubscriptionRoleFactory.make({}, simAws),
      distribution: "Random",
    });

    // When the same log stream is written to twice.
    await simLogsWriteLines(simAws, ["order placed"]);
    await simLogsWriteLines(simAws, ["order paid"]);

    // Then the two records have partition keys of their own.
    const records = await simLogsStreamedRecords(simAws, streamName);
    const keys = new Set(records.map((record) => record.partitionKey));

    assertSetSize(keys, 2);
  });

  it("draws random partition keys from the simulation's random source", async () => {
    // Given two simulations seeded alike, each with a random distribution.
    const seed = faker.number.int();
    const drawn = await Promise.all(
      [1, 2].map(async () => {
        const { simAws } = await simLogsWithTracker({
          simAws: new SimAws({ random: new SimSeededRandom(seed) }),
        });
        const { arn } = await simKinesisStreamFactory.make({}, simAws);

        await subscribe(simAws, {
          destinationArn: arn,
          roleArn: await simLogsSubscriptionRoleFactory.make({}, simAws),
          distribution: "Random",
        });

        // When each is written to.
        await simLogsWriteLines(simAws, ["order placed"]);

        const records = await simLogsStreamedRecords(simAws, "orders");

        return records.map((record) => record.partitionKey);
      }),
    );

    // Then the record has the same partition key in both.
    assertArrayLength(drawn[0], 1);
    assertArrayLength(drawn[1], 1);
    assertArrayEquals(drawn[0], drawn[1]);
  });

  it("delivers from a log stream whose name is too long for a key", async () => {
    // Given a log stream with the longest name CloudWatch Logs takes, in a
    // subscribed group.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);
    const longName = faker.string.alphanumeric(512);

    await subscribe(simAws, {
      destinationArn: arn,
      roleArn: await simLogsSubscriptionRoleFactory.make({}, simAws),
    });
    await simAws
      .logs()
      .createLogStream({ input: { logGroupName, logStreamName: longName } });

    // When it is written to.
    await simAws.logs().putLogEvents({
      input: {
        logGroupName,
        logStreamName: longName,
        logEvents: [
          { timestamp: simAws.now().getTime(), message: "order placed" },
        ],
      },
    });
    await simAws.backgroundTasksComplete();

    // Then the record is keyed by as much of the name as Kinesis takes, and
    // the document has all of it.
    const records = await simLogsStreamedRecords(simAws, "orders");

    assertArrayLength(records, 1);
    assertIdentical(records[0].partitionKey, longName.slice(0, 256));
    assertIdentical(records[0].document.logStream, longName);
  });
});
