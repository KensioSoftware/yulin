import {
  SimKinesisInvalidArgumentException,
  SimKinesisValidationException,
} from "../../error/sim-kinesis.error.js";
import type { SimKinesisShard } from "../../stream/sim-kinesis-shard.js";
import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";

/**
 * The most shards UpdateShardCount takes a stream to.
 */
const maxScaledShardCount = 10_000;

/**
 * How Kinesis writes a hash key, which is as a decimal with no leading zero.
 */
const hashKeyPattern = /^(?:0|[1-9]\d{0,38})$/u;

/**
 * Refuse to reshard a stream whose capacity Kinesis manages itself.
 */
export function assertSimKinesisProvisioned(stream: SimKinesisStream): void {
  if (stream.mode !== "PROVISIONED") {
    throw new SimKinesisValidationException(
      `Stream ${stream.name} is in ${stream.mode} capacity mode. Resharding ` +
        "is only supported for streams in PROVISIONED mode",
    );
  }
}

/**
 * The shard a request names, which has to be open to be split or merged.
 */
export function simKinesisReshardable(
  stream: SimKinesisStream,
  field: string,
  shardId: string | undefined,
): SimKinesisShard {
  if (shardId === undefined || shardId === "") {
    throw new SimKinesisInvalidArgumentException(`${field} is required`);
  }

  const shard = stream.requireShard(shardId);

  if (!shard.isOpen) {
    throw new SimKinesisInvalidArgumentException(
      `Shard ${shardId} in stream ${stream.name} has already been merged or ` +
        "split, and thus is not eligible for merging or splitting",
    );
  }

  return shard;
}

/**
 * The hash key a split starts its second child from.
 *
 * It has to leave at least one hash key to each child.
 */
export function simKinesisSplitPoint(
  shard: SimKinesisShard,
  newStartingHashKey: string | undefined,
): bigint {
  if (
    newStartingHashKey === undefined ||
    !hashKeyPattern.test(newStartingHashKey)
  ) {
    throw new SimKinesisInvalidArgumentException(
      `NewStartingHashKey '${newStartingHashKey}' is not a hash key`,
    );
  }

  const hashKey = BigInt(newStartingHashKey);
  const { startingHashKey, endingHashKey } = shard.hashKeyRange;

  if (hashKey <= startingHashKey || hashKey > endingHashKey) {
    throw new SimKinesisInvalidArgumentException(
      `NewStartingHashKey ${newStartingHashKey} does not split shard ` +
        `${shard.shardId}, whose hash keys run from ${startingHashKey} to ` +
        `${endingHashKey}`,
    );
  }

  return hashKey;
}

/**
 * Refuse to merge two shards with a gap between their hash keys.
 */
export function assertSimKinesisAdjacent(
  shard: SimKinesisShard,
  adjacent: SimKinesisShard,
): void {
  const { startingHashKey, endingHashKey } = shard.hashKeyRange;

  if (
    adjacent.hashKeyRange.startingHashKey !== endingHashKey + 1n &&
    adjacent.hashKeyRange.endingHashKey !== startingHashKey - 1n
  ) {
    throw new SimKinesisInvalidArgumentException(
      `Shards ${shard.shardId} and ${adjacent.shardId} are not an adjacent ` +
        "pair of shards eligible for merging",
    );
  }
}

/**
 * The shard count a request asks a stream to scale to.
 *
 * Real Kinesis goes no further than double the open shards, and no lower than
 * half of them, in one update. A stream that splits have taken past the most
 * shards an update goes to has to come back below that many.
 */
export function simKinesisScaledShardCount(
  target: number | undefined,
  current: number,
): number {
  if (target === undefined || !Number.isSafeInteger(target) || target < 1) {
    throw new SimKinesisInvalidArgumentException(
      `TargetShardCount ${target} is not a whole number of shards`,
    );
  }

  if (
    target > current * 2 ||
    target * 2 < current ||
    target > maxScaledShardCount ||
    (target === maxScaledShardCount && current > maxScaledShardCount)
  ) {
    throw new SimKinesisInvalidArgumentException(
      `UpdateShardCount cannot scale from ${current} open shards to ` +
        `${target}. One update goes to between half and double the open shard ` +
        `count, and to at most ${maxScaledShardCount} shards, or fewer than ` +
        "that from a stream with more",
    );
  }

  return target;
}
