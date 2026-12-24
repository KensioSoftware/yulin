import {
  simKinesisHashKeyRanges,
  simKinesisPartitionKeyHash,
  type SimKinesisHashKeyRange,
} from "./sim-kinesis-hash-key.js";
import { SimKinesisOpenShards } from "./sim-kinesis-open-shards.js";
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
  /** The shards taking records. */
  public readonly open = new SimKinesisOpenShards();

  private readonly sequenceNumbers = new SimKinesisSequenceNumbers();
  private readonly opened: SimKinesisShard[] = [];
  private trimmedTo: Date;

  constructor({ shardCount, openedAt }: SimKinesisShardMapProperties) {
    this.trimmedTo = openedAt;

    for (const hashKeyRange of simKinesisHashKeyRanges(shardCount)) {
      this.openShard(hashKeyRange, openedAt, []);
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
   * The oldest instant this stream holds anything from, as of the last trim.
   */
  get trimHorizon(): Date {
    return this.trimmedTo;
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
   * Put one record onto the open shard its hash key falls on.
   */
  place(record: SimKinesisPut): SimKinesisPutPlacement {
    const shard = this.open.covering(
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
      this.open.remove(parent);
    }

    const parentShardIds = parents.map((parent) => parent.shardId);

    for (const hashKeyRange of ranges) {
      this.openShard(hashKeyRange, at, parentShardIds);
    }
  }

  /**
   * Drop the records put before an instant, on every shard.
   *
   * An instant earlier than the last trim changes nothing. A stream told to
   * keep its records for longer gets none of the expired ones back.
   */
  trim(before: Date): void {
    if (before <= this.trimmedTo) {
      return;
    }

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
    const shard = new SimKinesisShard({
      ordinal: this.opened.length,
      hashKeyRange,
      startingSequenceNumber: this.sequenceNumbers.take(),
      openedAt,
      parentShardIds,
    });

    this.opened.push(shard);
    this.open.add(shard);
  }
}
