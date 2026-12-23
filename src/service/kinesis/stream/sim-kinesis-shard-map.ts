import { assertDefined } from "../../../util/type-guard/defined.js";
import {
  simKinesisHashKeyRanges,
  simKinesisPartitionKeyHash,
  type SimKinesisHashKeyRange,
} from "./sim-kinesis-hash-key.js";
import type {
  SimKinesisPut,
  SimKinesisPutPlacement,
} from "./sim-kinesis-put.js";
import { SimKinesisSequenceNumbers } from "./sim-kinesis-sequence-numbers.js";
import { SimKinesisShard } from "./sim-kinesis-shard.js";

interface SimKinesisShardMapProperties {
  readonly shardCount: number;
  readonly openedAt: Date;
}

/**
 * The shards of one stream, and which slice of the hash key space each holds.
 *
 * The open shards cover the whole space between them. Resharding replaces open
 * shards with others covering the same slices, and the ones it replaces stay
 * here, closed, for whoever has yet to read them.
 */
export class SimKinesisShardMap {
  private readonly sequenceNumbers = new SimKinesisSequenceNumbers();
  private readonly opened: SimKinesisShard[] = [];
  private trimmedTo: Date;

  constructor({ shardCount, openedAt }: SimKinesisShardMapProperties) {
    this.trimmedTo = openedAt;

    for (const range of simKinesisHashKeyRanges(shardCount)) {
      this.openShard(range, openedAt, []);
    }
  }

  /**
   * The shards the stream reports, in the order they were opened.
   *
   * A shard that closed before the retention window has expired, and is left
   * out.
   */
  get shards(): readonly SimKinesisShard[] {
    return this.opened.filter((shard) => shard.outlived(this.trimmedTo));
  }

  /**
   * Find a shard by its identifier, expired ones included.
   */
  find(shardId: string): SimKinesisShard | undefined {
    return this.opened.find((shard) => shard.shardId === shardId);
  }

  /**
   * The shards that were split or merged from a shard.
   */
  childrenOf(shardId: string): readonly SimKinesisShard[] {
    return this.opened.filter((shard) =>
      shard.parentShardIds.includes(shardId),
    );
  }

  /**
   * The open shard whose slice of the hash key space a key falls in.
   *
   * The ranges cover the whole space between them, so one of them always
   * matches whatever a 128 bit hash lands on.
   */
  covering(hashKey: bigint): SimKinesisShard {
    const shard = this.opened.find((candidate) => candidate.takes(hashKey));
    assertDefined(shard, `Kinesis shard covering hash key ${hashKey}`);

    return shard;
  }

  /**
   * Put one record onto the open shard its hash key falls on.
   */
  place(record: SimKinesisPut): SimKinesisPutPlacement {
    const shard = this.covering(
      record.explicitHashKey ?? simKinesisPartitionKeyHash(record.partitionKey),
    );
    const sequenceNumber = this.sequenceNumbers.take();

    shard.append(record, sequenceNumber);

    return { shardId: shard.shardId, sequenceNumber };
  }

  /**
   * Close parent shards and open their children in their place.
   *
   * The children have to cover exactly the slices the parents did.
   */
  replace(
    parents: readonly SimKinesisShard[],
    ranges: readonly SimKinesisHashKeyRange[],
    at: Date,
  ): void {
    for (const parent of parents) {
      parent.close(this.sequenceNumbers.take(), at);
    }

    const parentShardIds = parents.map((parent) => parent.shardId);

    for (const range of ranges) {
      this.openShard(range, at, parentShardIds);
    }
  }

  /**
   * Drop the records put before an instant, on every shard.
   */
  trim(before: Date): void {
    this.trimmedTo = before;

    for (const shard of this.opened) {
      shard.trim(before);
    }
  }

  private openShard(
    hashKeyRange: SimKinesisHashKeyRange,
    openedAt: Date,
    parentShardIds: readonly string[],
  ): void {
    this.opened.push(
      new SimKinesisShard({
        ordinal: this.opened.length,
        hashKeyRange,
        startingSequenceNumber: this.sequenceNumbers.take(),
        openedAt,
        parentShardIds,
      }),
    );
  }
}
