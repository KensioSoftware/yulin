import { DescribeStreamCommand } from "@aws-sdk/client-kinesis";
import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  shardIdOf,
  splitOrders,
} from "../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simKinesisStreamFactory } from "../stream/sim-kinesis-stream.factory.js";
import { simKinesisStartingShards } from "./sim-kinesis-starting-shards.js";

describe("The shards a consumer of a simulated Kinesis stream starts on", () => {
  it.each([
    { position: "LATEST", ordinals: [1, 2] },
    { position: "TRIM_HORIZON", ordinals: [0] },
    { position: "AT_TIMESTAMP", ordinals: [0] },
  ])(
    "starts at $position on shards $ordinals of a split stream",
    async ({ position, ordinals }) => {
      // Given a stream whose one shard has been split.
      const simAws = new SimAws();
      await simKinesisStreamFactory.make({}, simAws);
      await splitOrders(simAws);
      const { StreamDescription } = await simAws
        .kinesis()
        .describeStream(new DescribeStreamCommand({ StreamName: "orders" }));

      // When a consumer works out where to start.
      const starting = simKinesisStartingShards(
        StreamDescription.Shards,
        position,
      );

      // Then it takes the open shards at the end of the stream, and the oldest
      // shard from any earlier.
      assertIdentical(
        starting.join(","),
        ordinals.map((ordinal) => shardIdOf(ordinal)).join(","),
      );
    },
  );

  it("starts on the children of a shard that has expired", async () => {
    // Given a stream split longer ago than it keeps records for.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await splitOrders(simAws);
    await simAws.clock().advanceBy({ hours: 25 });
    const { StreamDescription } = await simAws
      .kinesis()
      .describeStream(new DescribeStreamCommand({ StreamName: "orders" }));

    // When a consumer starts at the trim horizon.
    const starting = simKinesisStartingShards(
      StreamDescription.Shards,
      "TRIM_HORIZON",
    );

    // Then the children are the oldest shards there are.
    assertIdentical(starting.join(","), `${shardIdOf(1)},${shardIdOf(2)}`);
  });
});
