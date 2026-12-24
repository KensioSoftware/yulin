import {
  DeleteStreamCommand,
  ListShardsCommand,
} from "@aws-sdk/client-kinesis";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertStringNotEmpty,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  listedShardIds,
  shardIdOf,
  splitOrders,
} from "../../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimKinesisExpiredNextTokenException,
  SimKinesisInvalidArgumentException,
  SimKinesisResourceNotFoundException,
} from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("Listing the shards of a simulated Kinesis stream", () => {
  it("pages through the shards by token", async () => {
    // Given a stream with three shards.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 3 }, simAws);

    // When they are listed two at a time.
    const first = await simAws
      .kinesis()
      .listShards(
        new ListShardsCommand({ StreamName: "orders", MaxResults: 2 }),
      );
    const second = await simAws
      .kinesis()
      .listShards(new ListShardsCommand({ NextToken: first.NextToken }));

    // Then the token picks up where the first page stopped, and the second page
    // has none.
    assertIdentical(
      first.Shards.map((shard) => shard.ShardId).join(","),
      `${shardIdOf(0)},${shardIdOf(1)}`,
    );
    assertStringNotEmpty(first.NextToken);
    assertIdentical(second.Shards[0]?.ShardId, shardIdOf(2));
    assertUndefined(second.NextToken);
  });

  it("keeps to its filter from one page to the next", async () => {
    // Given a split shard, whose two children are what AT_LATEST reports.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await splitOrders(simAws);

    // When the open shards are listed one at a time.
    const first = await simAws.kinesis().listShards(
      new ListShardsCommand({
        StreamName: "orders",
        MaxResults: 1,
        ShardFilter: { Type: "AT_LATEST" },
      }),
    );
    const second = await simAws
      .kinesis()
      .listShards(new ListShardsCommand({ NextToken: first.NextToken }));

    // Then neither page has the closed parent.
    assertIdentical(first.Shards[0]?.ShardId, shardIdOf(1));
    assertIdentical(second.Shards[0]?.ShardId, shardIdOf(2));
  });

  it("starts after the shard a request names", async () => {
    // Given a stream with two shards.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);

    // When the shards after the first are listed.
    const listed = await simAws.kinesis().listShards(
      new ListShardsCommand({
        StreamName: "orders",
        ExclusiveStartShardId: shardIdOf(0),
      }),
    );

    // Then the first is left out.
    assertIdentical(listed.Shards[0]?.ShardId, shardIdOf(1));
  });

  it("refuses a token more than 300 seconds old", async () => {
    // Given a token from a first page.
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);
    const { NextToken } = await simAws
      .kinesis()
      .listShards(
        new ListShardsCommand({ StreamName: "orders", MaxResults: 1 }),
      );

    // When it is used at 300 seconds, and again a second later.
    await simAws.clock().advanceBy({ seconds: 300 });
    const inTime = await simAws
      .kinesis()
      .listShards(new ListShardsCommand({ NextToken }));
    await simAws.clock().advanceBy({ seconds: 1 });
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().listShards(new ListShardsCommand({ NextToken })),
    );

    // Then only the later one is refused.
    assertIdentical(inTime.Shards[0]?.ShardId, shardIdOf(1));
    assertInstanceOf(error, SimKinesisExpiredNextTokenException);
  });

  it("refuses a token beside what the token already says", async () => {
    // Given a token from a first page.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);
    const { NextToken } = await simAws
      .kinesis()
      .listShards(
        new ListShardsCommand({ StreamName: "orders", MaxResults: 1 }),
      );

    // When a request sends it along with the stream name.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .kinesis()
        .listShards(new ListShardsCommand({ StreamName: "orders", NextToken })),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimKinesisInvalidArgumentException);
    assertStringIncludes(error.message, "StreamName");
  });

  it.each(["not a token", Buffer.from("[]").toString("base64url")])(
    "refuses the token %s",
    async (NextToken) => {
      // Given a simulated Kinesis that never wrote the token.
      const simAws = new SimAws();

      // When it is used.
      const error = await assertThrowsErrorAsync(async () =>
        simAws.kinesis().listShards(new ListShardsCommand({ NextToken })),
      );

      // Then it is refused.
      assertInstanceOf(error, SimKinesisInvalidArgumentException);
    },
  );

  it.each([0, 1.5, 10_001])(
    "refuses a MaxResults of %s",
    async (MaxResults) => {
      // Given a stream.
      const simAws = new SimAws();
      await simKinesisStreamFactory.make({}, simAws);

      // When a page of a size Kinesis does not allow is asked for.
      const error = await assertThrowsErrorAsync(async () =>
        simAws
          .kinesis()
          .listShards(
            new ListShardsCommand({ StreamName: "orders", MaxResults }),
          ),
      );

      // Then the request is refused.
      assertInstanceOf(error, SimKinesisInvalidArgumentException);
    },
  );

  it("tells a stream from an earlier one of the same name", async () => {
    // Given a stream.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);

    // When its shards are listed by when it was created, and by an instant
    // before that.
    const listed = await simAws.kinesis().listShards(
      new ListShardsCommand({
        StreamName: "orders",
        StreamCreationTimestamp: stream.createdAt,
      }),
    );
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().listShards(
        new ListShardsCommand({
          StreamName: "orders",
          StreamCreationTimestamp: new Date(0),
        }),
      ),
    );

    // Then the second finds no such stream.
    assertIdentical(listed.Shards[0]?.ShardId, shardIdOf(0));
    assertInstanceOf(error, SimKinesisResourceNotFoundException);
  });

  it("authorizes a token against the stream it was written for", async () => {
    // Given a token for one stream, and a Role that may list another's shards.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);
    const other = await simKinesisStreamFactory.make(
      { streamName: "refunds" },
      simAws,
    );
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["kinesis:ListShards"], resource: other.arn },
      simAws,
    );
    const { NextToken } = await simAws
      .kinesis()
      .listShards(
        new ListShardsCommand({ StreamName: "orders", MaxResults: 1 }),
      );

    // When the Role uses the token.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().listShards(new ListShardsCommand({ NextToken }), {
        caller: { kind: "arn", arn: role.Arn },
      }),
    );

    // Then IAM refuses it.
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("drops a closed shard once retention has passed it", async () => {
    // Given a stream keeping records for a day, with a shard split at the start
    // of it.
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simKinesisStreamFactory.make({}, simAws);
    await splitOrders(simAws);

    // When its shards are listed after a day, and after a second more.
    await simAws.clock().advanceBy({ hours: 24 });
    const kept = await listedShardIds(simAws);
    await simAws.clock().advanceBy({ seconds: 1 });
    const expired = await listedShardIds(simAws);

    // Then the parent is gone from the second listing.
    assertIdentical(kept.join(","), [0, 1, 2].map(shardIdOf).join(","));
    assertIdentical(expired.join(","), [1, 2].map(shardIdOf).join(","));
  });

  it("refuses a token for a stream deleted since", async () => {
    // Given a token for a stream, which is then deleted and made again.
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);
    const { NextToken } = await simAws
      .kinesis()
      .listShards(
        new ListShardsCommand({ StreamName: "orders", MaxResults: 1 }),
      );
    await simAws
      .kinesis()
      .deleteStream(new DeleteStreamCommand({ StreamName: "orders" }));
    await simAws.clock().advanceBy({ seconds: 1 });
    await simKinesisStreamFactory.make({ shardCount: 2 }, simAws);

    // When the token is used.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().listShards(new ListShardsCommand({ NextToken })),
    );

    // Then it does not read on into the new stream.
    assertInstanceOf(error, SimKinesisResourceNotFoundException);
  });

  it("refuses a creation time that is no date", async () => {
    // Given a stream.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When its shards are listed by an invalid date.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().listShards({
        input: {
          StreamName: "orders",
          StreamCreationTimestamp: new Date(NaN),
        },
      }),
    );

    // Then the request is refused as Kinesis refuses one.
    assertInstanceOf(error, SimKinesisInvalidArgumentException);
    assertStringIncludes(error.message, "StreamCreationTimestamp");
  });
});
