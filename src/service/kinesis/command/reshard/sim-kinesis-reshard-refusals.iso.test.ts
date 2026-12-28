import {
  CreateStreamCommand,
  SplitShardCommand,
  UpdateShardCountCommand,
} from "@aws-sdk/client-kinesis";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  mergeOrders,
  middleHashKey,
  shardIdOf,
  splitOrders,
} from "../../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimKinesisInvalidArgumentException,
  SimKinesisResourceNotFoundException,
  SimKinesisValidationException,
} from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("What simulated Kinesis refuses to reshard", () => {
  it("refuses to split or merge a shard that is already closed", async () => {
    // Given a stream whose first shard has been split.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    await splitOrders(simAws);

    // When that shard is split again, and merged with one of its children.
    const split = await assertThrowsErrorAsync(async () => splitOrders(simAws));
    const merged = await assertThrowsErrorAsync(async () =>
      mergeOrders(simAws, shardIdOf(1), shardIdOf(0)),
    );

    // Then each is refused as already resharded.
    assertInstanceOf(split, SimKinesisInvalidArgumentException);
    assertStringIncludes(split.message, "already been merged or split");
    assertInstanceOf(merged, SimKinesisInvalidArgumentException);
  });

  it.each(["0", "007", "-1", "middle", (2n ** 128n).toString()])(
    "refuses to split a shard at the hash key %s",
    async (hashKey) => {
      // Given a stream with one shard.
      const simAws = new SimAws();
      await simKinesisStreamFactory.make({}, simAws);

      // When the shard is split somewhere that would leave a child with no hash
      // keys, or at something that is not a hash key.
      const error = await assertThrowsErrorAsync(async () =>
        splitOrders(simAws, shardIdOf(0), hashKey),
      );

      // Then the split is refused.
      assertInstanceOf(error, SimKinesisInvalidArgumentException);
      assertStringIncludes(error.message, "NewStartingHashKey");
    },
  );

  it("refuses a split naming no hash key or no shard", async () => {
    // Given a stream with one shard.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When a split leaves out the hash key, then the shard.
    const noHashKey = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().splitShard({
        input: { StreamName: "orders", ShardToSplit: shardIdOf(0) },
      }),
    );
    const noShard = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().splitShard({
        input: { StreamName: "orders", NewStartingHashKey: middleHashKey },
      }),
    );

    // Then each is refused for what it left out.
    assertStringIncludes(noHashKey.message, "NewStartingHashKey");
    assertStringIncludes(noShard.message, "ShardToSplit is required");
  });

  it("refuses a shard the stream does not have", async () => {
    // Given a stream with one shard.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When a second one is split.
    const error = await assertThrowsErrorAsync(async () =>
      splitOrders(simAws, shardIdOf(1)),
    );

    // Then there is no such shard.
    assertInstanceOf(error, SimKinesisResourceNotFoundException);
  });

  it("refuses to merge shards that are not side by side", async () => {
    // Given a stream with three shards.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({ shardCount: 3 }, simAws);

    // When the outer two are merged, and one is merged with itself.
    const apart = await assertThrowsErrorAsync(async () =>
      mergeOrders(simAws, shardIdOf(0), shardIdOf(2)),
    );
    const itself = await assertThrowsErrorAsync(async () =>
      mergeOrders(simAws, shardIdOf(0), shardIdOf(0)),
    );

    // Then neither is a pair Kinesis merges.
    assertStringIncludes(apart.message, "not an adjacent pair");
    assertStringIncludes(itself.message, "not an adjacent pair");
  });

  it("refuses to reshard an on-demand stream", async () => {
    // Given a stream whose capacity Kinesis manages.
    const simAws = new SimAws();
    await simAws.kinesis().createStream(
      new CreateStreamCommand({
        StreamName: "orders",
        StreamModeDetails: { StreamMode: "ON_DEMAND" },
      }),
    );

    // When it is split and scaled.
    const split = await assertThrowsErrorAsync(async () => splitOrders(simAws));
    const scaled = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().updateShardCount(
        new UpdateShardCountCommand({
          StreamName: "orders",
          TargetShardCount: 5,
          ScalingType: "UNIFORM_SCALING",
        }),
      ),
    );

    // Then both are refused for the mode.
    assertInstanceOf(split, SimKinesisValidationException);
    assertIdentical(scaled.name, "ValidationException");
  });

  it("refuses a caller without the action", async () => {
    // Given a Role that may merge shards and nothing else.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["kinesis:MergeShards"] },
      simAws,
    );

    // When it splits one.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().splitShard(
        new SplitShardCommand({
          StreamName: "orders",
          ShardToSplit: shardIdOf(0),
          NewStartingHashKey: middleHashKey,
        }),
        { caller: { kind: "arn", arn: role.Arn } },
      ),
    );

    // Then IAM refuses it.
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
