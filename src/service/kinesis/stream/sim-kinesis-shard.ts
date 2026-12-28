import type { SimKinesisHashKeyRange } from "./sim-kinesis-hash-key.js";
import type { SimKinesisPut } from "./sim-kinesis-put.js";
import { SimKinesisRecord } from "./sim-kinesis-record.js";

/**
 * How many digits Kinesis pads a shard identifier's ordinal to.
 */
const shardOrdinalDigits = 12;

/**
 * The identifier the shard at an ordinal carries.
 *
 * Kinesis shapes these as `shardId-000000000000`, counting from zero, and a
 * consumer that stores a shard identifier stores that string.
 */
export function simKinesisShardId(ordinal: number): string {
  return `shardId-${ordinal.toString().padStart(shardOrdinalDigits, "0")}`;
}

/**
 * What closing a shard leaves behind.
 */
interface SimKinesisShardClosure {
  readonly endingSequenceNumber: string;
  readonly at: Date;
}

interface SimKinesisShardProperties {
  readonly ordinal: number;
  readonly hashKeyRange: SimKinesisHashKeyRange;
  readonly startingSequenceNumber: string;
  readonly openedAt: Date;
  readonly parentShardIds: readonly string[];
}

/**
 * One shard of one stream, and the records put onto it.
 *
 * A shard owns a slice of the hash key space, and it takes the records whose
 * partition keys hash into that slice. Resharding closes it. A closed shard
 * takes no more records and keeps the ones it has until retention drops them.
 */
export class SimKinesisShard {
  public readonly shardId: string;
  public readonly hashKeyRange: SimKinesisHashKeyRange;
  public readonly openedAt: Date;

  /**
   * The shards this one was split or merged from. A split gives one parent and
   * a merge gives two, with the shard named by `ShardToMerge` first.
   */
  public readonly parentShardIds: readonly string[];

  /**
   * The sequence number this shard opened at.
   *
   * Real Kinesis gives a shard one when it is created, before any record is on
   * it, and reports it in the shard's sequence number range. It stays where it
   * is as records are put and trimmed, so it is a fact about the shard rather
   * than about what the shard currently holds.
   */
  public readonly startingSequenceNumber: string;

  private readonly written: SimKinesisRecord[] = [];
  private closure: SimKinesisShardClosure | undefined;

  constructor(properties: SimKinesisShardProperties) {
    this.shardId = simKinesisShardId(properties.ordinal);
    this.hashKeyRange = properties.hashKeyRange;
    this.startingSequenceNumber = properties.startingSequenceNumber;
    this.openedAt = properties.openedAt;
    this.parentShardIds = properties.parentShardIds;
  }

  /**
   * The records on this shard, oldest first.
   */
  get records(): readonly SimKinesisRecord[] {
    return this.written;
  }

  /**
   * The sequence number of the newest record on this shard.
   */
  get latestSequenceNumber(): string | undefined {
    return this.written.at(-1)?.sequenceNumber;
  }

  /**
   * Whether this shard still takes records.
   */
  get isOpen(): boolean {
    return this.closure === undefined;
  }

  /**
   * The sequence number this shard closed at.
   */
  get endingSequenceNumber(): string | undefined {
    return this.closure?.endingSequenceNumber;
  }

  /**
   * Whether this shard is open and a hash key falls in its slice of the space.
   */
  takes(hashKey: bigint): boolean {
    const { startingHashKey, endingHashKey } = this.hashKeyRange;

    return (
      this.isOpen && hashKey >= startingHashKey && hashKey <= endingHashKey
    );
  }

  /**
   * Whether this shard was still open at an instant, or closed after it.
   */
  outlived(instant: Date): boolean {
    return (
      this.closure === undefined ||
      this.closure.at.getTime() >= instant.getTime()
    );
  }

  /**
   * Put a record onto this shard.
   */
  append(record: SimKinesisPut, sequenceNumber: string): void {
    this.written.push(
      new SimKinesisRecord({ ...record, sequenceNumber, arrivedAt: record.at }),
    );
  }

  /**
   * Take no more records.
   */
  close(endingSequenceNumber: string, at: Date): void {
    this.closure = { endingSequenceNumber, at };
  }

  /**
   * Drop the records put before an instant.
   *
   * Real Kinesis moves a reader asking for a trimmed position on to the trim
   * horizon rather than refusing it, so nothing here has to remember how far
   * trimming got.
   */
  trim(before: Date): void {
    const surviving = this.written.findIndex(
      (record) => record.arrivedAt.getTime() >= before.getTime(),
    );

    this.written.splice(0, surviving === -1 ? this.written.length : surviving);
  }
}
