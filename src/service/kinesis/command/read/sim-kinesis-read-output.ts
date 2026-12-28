import type { SimKinesisRecord } from "../../stream/sim-kinesis-record.js";
import type { SimKinesisShard } from "../../stream/sim-kinesis-shard.js";
import { simKinesisShardIteratorToken } from "../../stream/sim-kinesis-shard-iterator.js";
import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";
import type { SimKinesisStreamPosition } from "../../stream/sim-kinesis-stream-position.js";
import { simKinesisShardRead } from "../../stream/sim-kinesis-stream-read.js";
import { simKinesisHashKeyRangeOutput } from "../shard/sim-kinesis-shard-output.js";
import type {
  SimGetRecordsCommandOutput,
  SimKinesisRecordOutput,
} from "./read.command.js";

/**
 * How far behind the tip of the shard a read left the reader.
 *
 * Zero means caught up, which is what a reader that took everything the shard
 * holds is. Otherwise it is the age of the last record handed back, which is
 * how far the reader still has to travel in time to reach the newest one.
 */
export function simKinesisMillisBehindLatest(
  available: readonly SimKinesisRecord[],
  returned: readonly SimKinesisRecord[],
  now: Date,
): number {
  const last = returned.at(-1);

  if (
    last === undefined ||
    last.sequenceNumber === available.at(-1)?.sequenceNumber
  ) {
    return 0;
  }

  return now.getTime() - last.arrivedAt.getTime();
}

/**
 * One record as GetRecords hands it back.
 *
 * The bytes and the instant are copies, as they would be coming off the wire.
 * A consumer that decodes in place, or that shifts a timestamp to its own zone,
 * would otherwise be editing what is still on the stream.
 */
export function simKinesisRecordOutput(
  record: SimKinesisRecord,
): SimKinesisRecordOutput {
  return {
    SequenceNumber: record.sequenceNumber,
    ApproximateArrivalTimestamp: new Date(record.arrivedAt),
    Data: Uint8Array.from(record.data),
    PartitionKey: record.partitionKey,
  };
}

/**
 * Where a reader goes next.
 *
 * That is the next iterator until the reader has taken everything off a closed
 * shard. The response then names the shard's children instead.
 */
export function simKinesisReadOnward(
  stream: SimKinesisStream,
  shard: SimKinesisShard,
  next: SimKinesisStreamPosition,
  now: Date,
): Pick<SimGetRecordsCommandOutput, "NextShardIterator" | "ChildShards"> {
  if (
    !shard.isOpen &&
    simKinesisShardRead(shard, next, 1).records.length === 0
  ) {
    return {
      ChildShards: stream.childrenOf(shard).map((child) => ({
        ShardId: child.shardId,
        ParentShards: child.parentShardIds,
        HashKeyRange: simKinesisHashKeyRangeOutput(child),
      })),
    };
  }

  return {
    NextShardIterator: simKinesisShardIteratorToken({
      streamArn: stream.arn,
      shardId: shard.shardId,
      position: next,
      issuedAt: now,
    }),
  };
}
