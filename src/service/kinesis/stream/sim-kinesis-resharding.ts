import {
  simKinesisHashKeyRanges,
  type SimKinesisHashKeyRange,
} from "./sim-kinesis-hash-key.js";
import { SimKinesisScalingLimit } from "./sim-kinesis-scaling-limit.js";
import type { SimKinesisShard } from "./sim-kinesis-shard.js";
import type { SimKinesisShardMap } from "./sim-kinesis-shard-map.js";

/**
 * The changes a request can make to which shards one stream has.
 */
export class SimKinesisResharding {
  private readonly shards: SimKinesisShardMap;
  private readonly scalingLimit = new SimKinesisScalingLimit();

  constructor(shards: SimKinesisShardMap) {
    this.shards = shards;
  }

  /**
   * Split a shard in two at a hash key, which the second child starts from.
   */
  split(shard: SimKinesisShard, newStartingHashKey: bigint, at: Date): void {
    const { startingHashKey, endingHashKey } = shard.hashKeyRange;

    this.shards.replace(
      [shard],
      [
        { startingHashKey, endingHashKey: newStartingHashKey - 1n },
        { startingHashKey: newStartingHashKey, endingHashKey },
      ],
      at,
    );
  }

  /**
   * Merge two shards that sit side by side in the hash key space.
   */
  merge(shard: SimKinesisShard, adjacent: SimKinesisShard, at: Date): void {
    const [low, high] =
      shard.hashKeyRange.startingHashKey < adjacent.hashKeyRange.startingHashKey
        ? [shard, adjacent]
        : [adjacent, shard];

    this.shards.replace(
      [shard, adjacent],
      [
        {
          startingHashKey: low.hashKeyRange.startingHashKey,
          endingHashKey: high.hashKeyRange.endingHashKey,
        },
      ],
      at,
    );
  }

  /**
   * Reshard into a number of equal slices, as UpdateShardCount does.
   *
   * Real Kinesis gets there by splitting and merging, which can open shards
   * that the same update closes again. This does the same. It splits every open
   * shard that crosses a boundary of the slices being aimed for, then merges
   * the pieces inside each slice.
   */
  scaleTo(shardCount: number, at: Date): void {
    this.scalingLimit.take(at);

    const slices = simKinesisHashKeyRanges(shardCount);

    for (const { startingHashKey } of slices) {
      const crossed = this.shards.open.covering(startingHashKey);

      if (crossed.hashKeyRange.startingHashKey < startingHashKey) {
        this.split(crossed, startingHashKey, at);
      }
    }

    for (const slice of slices) {
      this.mergeWithin(slice, at);
    }
  }

  /**
   * Merge the open shards inside a slice, two at a time, until one covers it.
   */
  private mergeWithin(slice: SimKinesisHashKeyRange, at: Date): void {
    let shard = this.shards.open.covering(slice.startingHashKey);

    while (shard.hashKeyRange.endingHashKey < slice.endingHashKey) {
      const next = shard.hashKeyRange.endingHashKey + 1n;

      this.merge(shard, this.shards.open.covering(next), at);
      shard = this.shards.open.covering(slice.startingHashKey);
    }
  }
}
