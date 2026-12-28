import type { SimKinesisShard } from "../../stream/sim-kinesis-shard.js";
import type {
  SimKinesisHashKeyRangeOutput,
  SimKinesisShardOutput,
} from "../stream/stream.command.js";

/**
 * A shard's slice of the hash key space, as Kinesis reports it.
 *
 * The bounds are decimal strings because the space runs to 2^128.
 */
export function simKinesisHashKeyRangeOutput(
  shard: SimKinesisShard,
): SimKinesisHashKeyRangeOutput {
  return {
    StartingHashKey: shard.hashKeyRange.startingHashKey.toString(),
    EndingHashKey: shard.hashKeyRange.endingHashKey.toString(),
  };
}

/**
 * One shard, as DescribeStream and ListShards report it.
 *
 * An open shard has no ending sequence number. A reader tells an open shard
 * from a closed one by that.
 */
export function simKinesisShardOutput(
  shard: SimKinesisShard,
): SimKinesisShardOutput {
  const [parent, adjacentParent] = shard.parentShardIds;
  const { endingSequenceNumber } = shard;

  return {
    ShardId: shard.shardId,
    ...(parent !== undefined && { ParentShardId: parent }),
    ...(adjacentParent !== undefined && {
      AdjacentParentShardId: adjacentParent,
    }),
    HashKeyRange: simKinesisHashKeyRangeOutput(shard),
    SequenceNumberRange: {
      StartingSequenceNumber: shard.startingSequenceNumber,
      ...(endingSequenceNumber !== undefined && {
        EndingSequenceNumber: endingSequenceNumber,
      }),
    },
  };
}
