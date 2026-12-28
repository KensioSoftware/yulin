import { DeleteEventSourceMappingCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  mergeOrders,
  middleHashKey,
  putOrderAt,
  scaleOrders,
  shardIdOf,
  splitOrders,
} from "../../../../../../test/kinesis/kinesis-shards.js";
import { simAwsWithKinesisEventSource } from "../../../../../../test/lambda/kinesis-event-source-fixture.js";
import { SimAws } from "../../../../aws/sim-aws.js";
import type { SimLambdaKinesisStreamEvent } from "./sim-lambda-kinesis-stream-event.types.js";

/**
 * The records the function was given, each as the shard's last digit and the
 * order it held.
 */
function deliveriesIn(events: readonly SimLambdaKinesisStreamEvent[]): string {
  return events
    .flatMap((event) => event.Records)
    .map(({ eventID, kinesis }) => {
      const order = Buffer.from(kinesis.data, "base64").toString();
      const [shardId = ""] = eventID.split(":", 1);

      return `${shardId.at(-1)}:${order}`;
    })
    .join(" ");
}

/**
 * Let everything waiting on the mapping's polls happen.
 */
async function settle(simAws: SimAws): Promise<void> {
  await simAws.clock().advanceBy({ seconds: 5 });
}

describe("A Lambda event source mapping on a resharded Kinesis stream", () => {
  it("follows a split shard to its children", async () => {
    // Given a mapping that has read a record off its stream's one shard.
    const { simAws, events } = await simAwsWithKinesisEventSource();
    await putOrderAt(simAws, "order-1", "0");
    await settle(simAws);

    // When the shard is split and a record put on each child.
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-2", "0");
    await putOrderAt(simAws, "order-3", middleHashKey);
    await settle(simAws);
    await putOrderAt(simAws, "order-4", "0");
    await settle(simAws);

    // Then the function gets each of them once, named by the child it is on.
    assertIdentical(
      deliveriesIn(events),
      "0:order-1 1:order-2 2:order-3 1:order-4",
    );
  });

  it("finishes a parent shard before starting on its children", async () => {
    // Given a mapping delivering one record at a time, and a split shard with
    // records on the parent and on a child.
    const { simAws, events } = await simAwsWithKinesisEventSource({
      batchSize: 1,
    });
    await putOrderAt(simAws, "order-1", "0");
    await putOrderAt(simAws, "order-2", "0");
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-3", "0");

    // When the mapping polls.
    await settle(simAws);

    // Then the records arrive in the order they were put.
    assertIdentical(deliveriesIn(events), "0:order-1 0:order-2 1:order-3");
  });

  it("holds a child back while its parent's batch is failing", async () => {
    // Given a function that fails the first time it is given order-1.
    let failures = 0;
    const { simAws, events } = await simAwsWithKinesisEventSource({
      handlerResult: () => {
        failures += 1;

        if (failures === 1) {
          throw new Error("order-1 is not ready");
        }

        return undefined;
      },
    });

    // When order-1 is put, its shard split, and order-2 put on a child.
    await putOrderAt(simAws, "order-1", "0");
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-2", "0");
    await simAws.backgroundTasksComplete();
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then order-1 is delivered again before order-2 is delivered at all.
    assertIdentical(deliveriesIn(events), "0:order-1 0:order-1 1:order-2");
  });

  it("starts a merged shard once both its parents are finished", async () => {
    // Given a mapping on a stream with two shards.
    const { simAws, events } = await simAwsWithKinesisEventSource({
      shardCount: 2,
    });

    // When a record is put on each, the shards merged, and another put.
    await putOrderAt(simAws, "order-1", "0");
    await putOrderAt(simAws, "order-2", middleHashKey);
    await mergeOrders(simAws, shardIdOf(0), shardIdOf(1));
    await putOrderAt(simAws, "order-3", "0");
    await settle(simAws);

    // Then the merged shard's record arrives once, after both parents'.
    assertIdentical(deliveriesIn(events), "0:order-1 1:order-2 2:order-3");
  });

  it("follows a stream through several updates to its shard count", async () => {
    // Given a mapping on a stream with one shard.
    const { simAws, events } = await simAwsWithKinesisEventSource();

    // When the stream is scaled to two shards and three, and a record put.
    await scaleOrders(simAws, 2);
    await scaleOrders(simAws, 3);
    await putOrderAt(simAws, "order-1", "0");
    await settle(simAws);

    // Then the function gets it, whichever shard it took to reach it.
    assertArrayLength(events, 1);
  });

  it("reads a split shard from the start of a mapping at LATEST", async () => {
    // Given a mapping starting at the end of its stream.
    const { simAws, events } = await simAwsWithKinesisEventSource({
      startingPosition: "LATEST",
    });
    await settle(simAws);

    // When the shard is split and a record put before the mapping next polls.
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-1", "0");
    await settle(simAws);

    // Then the record is not passed over.
    assertIdentical(deliveriesIn(events), "1:order-1");
  });

  it("keeps to its timestamp on a child shard", async () => {
    // Given a stream split an hour before the instant a mapping starts at, with
    // a record either side of that instant.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const startsAt = new Date(simAws.clock().now().getTime() + 3_600_000);
    const { events } = await simAwsWithKinesisEventSource({
      simAws,
      startingPosition: "AT_TIMESTAMP",
      startingPositionTimestamp: startsAt,
    });
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-1", "0");
    await simAws.clock().advanceBy({ hours: 2 });

    // When a record is put after the instant.
    await putOrderAt(simAws, "order-2", "0");
    await settle(simAws);

    // Then only that one is delivered.
    assertIdentical(deliveriesIn(events), "1:order-2");
  });

  it("reads on after more than five minutes with no records", async () => {
    // Given a mapping that read a record and then had nothing to do for hours.
    const { simAws, events } = await simAwsWithKinesisEventSource();
    await putOrderAt(simAws, "order-1", "0");
    await simAws.clock().advanceBy({ hours: 3 });

    // When another record is put.
    await putOrderAt(simAws, "order-2", "0");
    await settle(simAws);

    // Then the place it held has not expired.
    assertIdentical(deliveriesIn(events), "0:order-1 0:order-2");
  });

  it("follows nothing once the mapping is deleted", async () => {
    // Given a mapping deleted before its stream is resharded.
    const { simAws, events, uuid } = await simAwsWithKinesisEventSource();
    await settle(simAws);
    await simAws
      .lambda()
      .deleteEventSourceMapping(
        new DeleteEventSourceMappingCommand({ UUID: uuid }),
      );

    // When the shard is split and a record put on a child.
    await splitOrders(simAws);
    await putOrderAt(simAws, "order-1", "0");
    await settle(simAws);

    // Then the function is not called.
    assertArrayEmpty(events);
  });
});
