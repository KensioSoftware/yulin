import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimKinesisSucceedingShard } from "../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import type { SimFirehoseArrival } from "../../delivery/sim-firehose-delivery.js";
import type { SimFirehoseRecordSource } from "../sim-firehose-record-source.js";

/**
 * The stream a delivery stream reads, and who it reads as.
 */
export interface SimFirehoseSourceStream {
  readonly records: SimFirehoseRecordSource;
  readonly streamArn: string;
  readonly caller: SimAwsCaller;
}

/**
 * What one read of a shard came back with.
 *
 * The children are there once the read has reached the end of a shard that has
 * been split or merged.
 */
export interface SimFirehoseSourceShardRead {
  readonly records: readonly SimFirehoseArrival[];
  readonly children?: readonly SimKinesisSucceedingShard[] | undefined;
}

/**
 * One shard of the stream a delivery stream reads, and the place it has
 * reached on it.
 *
 * The place is an iterator rather than a sequence number, which is what a read
 * hands back and what the next read carries.
 */
export class SimFirehoseSourceShard {
  public readonly shardId: string;

  private readonly source: SimFirehoseSourceStream;
  private iterator: string;

  private constructor(
    source: SimFirehoseSourceStream,
    shardId: string,
    iterator: string,
  ) {
    this.source = source;
    this.shardId = shardId;
    this.iterator = iterator;
  }

  /**
   * Open a shard, as the source Role.
   *
   * A delivery stream starts at the end of the shards it finds open, and at the
   * beginning of one opened by a later reshard. The iterator is taken now
   * rather than at the first read. LATEST means "after the newest record on the
   * shard when the iterator was made", so leaving it until something has been
   * put would step over the record that woke the delivery stream up.
   */
  static async open(
    source: SimFirehoseSourceStream,
    shardId: string,
    from: "LATEST" | "TRIM_HORIZON",
  ): Promise<SimFirehoseSourceShard> {
    const { records, streamArn, caller } = source;
    const opened = await records.getShardIterator(
      {
        input: {
          StreamARN: streamArn,
          ShardId: shardId,
          ShardIteratorType: from,
        },
      },
      { caller },
    );

    return new this(source, shardId, opened.ShardIterator);
  }

  /**
   * Read up to a limit of records from where the last read left off, as they
   * reach the delivery stream.
   */
  async read(limit: number): Promise<SimFirehoseSourceShardRead> {
    const { records, caller } = this.source;
    const read = await records.getRecords(
      {
        input: {
          ShardIterator: records.streamActivity().renewed(this.iterator),
          Limit: limit,
        },
      },
      { caller },
    );

    const arrivals = read.Records.map((record) => ({
      recordId: this.shardId + record.SequenceNumber,
      data: record.Data,
      kinesis: {
        shardId: this.shardId,
        sequenceNumber: record.SequenceNumber,
        partitionKey: record.PartitionKey,
        arrivedAt: record.ApproximateArrivalTimestamp,
      },
    }));

    if (read.NextShardIterator === undefined) {
      return { records: arrivals, children: read.ChildShards ?? [] };
    }

    this.iterator = read.NextShardIterator;

    return { records: arrivals };
  }
}
