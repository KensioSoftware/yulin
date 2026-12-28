import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import type { SimKinesisStreamActivity } from "../../stream/sim-kinesis-stream-activity.js";
import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";
import type { SimKinesisRequestOptions } from "../sim-kinesis-request-options.js";
import type { SimKinesisStreamAccess } from "../sim-kinesis-stream-access.js";
import type { SimKinesisStreamRef } from "../sim-kinesis-stream-ref.js";
import type {
  SimMergeShardsCommand,
  SimMergeShardsCommandOutput,
  SimSplitShardCommand,
  SimSplitShardCommandOutput,
  SimUpdateShardCountCommand,
  SimUpdateShardCountCommandOutput,
} from "./reshard.command.js";
import {
  assertSimKinesisAdjacent,
  assertSimKinesisProvisioned,
  simKinesisReshardable,
  simKinesisScaledShardCount,
  simKinesisSplitPoint,
} from "./sim-kinesis-reshard-inputs.js";

interface SimKinesisReshardCommandsProperties {
  readonly access: SimKinesisStreamAccess;
  readonly activity: SimKinesisStreamActivity;
  readonly background: BackgroundScheduler;
}

/**
 * The commands that change which shards a stream has.
 *
 * Each is finished by the time it answers. Real Kinesis reports the stream as
 * `UPDATING` for a while first. Whatever reads the stream is woken afterwards,
 * since it has closed shards to finish and new ones to start.
 */
export class SimKinesisReshardCommands {
  private readonly access: SimKinesisStreamAccess;
  private readonly activity: SimKinesisStreamActivity;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimKinesisReshardCommandsProperties) {
    this.access = properties.access;
    this.activity = properties.activity;
    this.background = properties.background;
  }

  /**
   * Split a shard in two.
   */
  splitShard(
    command: SimSplitShardCommand,
    options?: SimKinesisRequestOptions,
  ): SimSplitShardCommandOutput {
    const { input } = command;
    const stream = this.provisioned("kinesis:SplitShard", input, options);
    const shard = simKinesisReshardable(
      stream,
      "ShardToSplit",
      input.ShardToSplit,
    );

    stream.resharding.split(
      shard,
      simKinesisSplitPoint(shard, input.NewStartingHashKey),
      this.background.now(),
    );
    this.activity.recordsAvailable(stream.arn);

    return { $metadata: {} };
  }

  /**
   * Merge two shards whose hash keys run on from each other.
   */
  mergeShards(
    command: SimMergeShardsCommand,
    options?: SimKinesisRequestOptions,
  ): SimMergeShardsCommandOutput {
    const { input } = command;
    const stream = this.provisioned("kinesis:MergeShards", input, options);
    const shard = simKinesisReshardable(
      stream,
      "ShardToMerge",
      input.ShardToMerge,
    );
    const adjacent = simKinesisReshardable(
      stream,
      "AdjacentShardToMerge",
      input.AdjacentShardToMerge,
    );

    assertSimKinesisAdjacent(shard, adjacent);
    stream.resharding.merge(shard, adjacent, this.background.now());
    this.activity.recordsAvailable(stream.arn);

    return { $metadata: {} };
  }

  /**
   * Reshard a stream into a number of equal shards.
   */
  updateShardCount(
    command: SimUpdateShardCountCommand,
    options?: SimKinesisRequestOptions,
  ): SimUpdateShardCountCommandOutput {
    const { input } = command;
    const stream = this.provisioned("kinesis:UpdateShardCount", input, options);

    if (input.ScalingType !== "UNIFORM_SCALING") {
      throw new SimKinesisInvalidArgumentException(
        `ScalingType '${input.ScalingType}' is not UNIFORM_SCALING`,
      );
    }

    const current = stream.openShards.length;
    const target = simKinesisScaledShardCount(input.TargetShardCount, current);

    stream.resharding.scaleTo(target, this.background.now());
    this.activity.recordsAvailable(stream.arn);

    return {
      $metadata: {},
      StreamName: stream.name,
      StreamARN: stream.arn,
      CurrentShardCount: current,
      TargetShardCount: target,
    };
  }

  private provisioned(
    action: string,
    input: SimKinesisStreamRef,
    options: SimKinesisRequestOptions | undefined,
  ): SimKinesisStream {
    const stream = this.access.require(action, input, options);
    assertSimKinesisProvisioned(stream);

    return stream;
  }
}
