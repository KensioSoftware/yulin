import type { SimAwsCaller } from "../../../../aws/caller/sim-aws-caller.js";
import type { SimKinesisSucceedingShard } from "../../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import type { SimLambdaEventSourceStartingPosition } from "../../sim-lambda-event-source-starting-position.js";
import type {
  SimLambdaEventSourceStreamPosition,
  SimLambdaEventSourceStreamProgressBatch,
  SimLambdaEventSourceStreamRequest,
  SimLambdaEventSourceStreamWatcher,
} from "../sim-lambda-event-source-streams.js";

/**
 * One record as a Kinesis stream hands it to a poller.
 *
 * These are the Kinesis API's own names for the parts of a record. Turning them
 * into the event a function sees is the event builder's job, and it is a real
 * translation rather than a copy: the API gives raw bytes and an instant where
 * the event gives base64 and epoch seconds.
 */
export interface SimLambdaKinesisStreamRecord {
  readonly SequenceNumber?: string | undefined;
  readonly ApproximateArrivalTimestamp?: Date | undefined;
  readonly Data?: Uint8Array | undefined;
  readonly PartitionKey?: string | undefined;
}

/**
 * A mapping's request for the shards it starts on.
 */
export interface SimLambdaKinesisShardsRequest extends SimLambdaEventSourceStreamRequest {
  readonly startingPosition: SimLambdaEventSourceStartingPosition;
}

/**
 * A poller's read of one shard, made as the function's execution role.
 *
 * A Kinesis stream has any number of shards, so which shard is being read is
 * part of the request. That is the difference from the DynamoDB
 * stream reader, where the stream has one shard and the poller never names it.
 */
export interface SimLambdaKinesisShardReadRequest extends SimLambdaEventSourceStreamRequest {
  readonly shardId: string;
  readonly position: SimLambdaEventSourceStreamPosition;
  readonly batchSize: number;
}

/**
 * What one read of a shard came back with.
 *
 * The child shards are there once a read has drained a closed shard.
 */
export interface SimLambdaKinesisStreamBatch extends SimLambdaEventSourceStreamProgressBatch {
  readonly childShards?: readonly SimKinesisSucceedingShard[] | undefined;
  readonly records: readonly SimLambdaKinesisStreamRecord[];
}

/**
 * The Kinesis streams a simulated Lambda event source mapping polls.
 *
 * This is the narrow slice of simulated Kinesis that polling needs, kept as an
 * interface so Lambda depends on what it does with a stream rather than on the
 * Kinesis service object. Every operation carries the caller, because polling
 * on real Lambda is done with the function's execution role and is refused when
 * that role has no permission for it.
 */
export interface SimLambdaKinesisStreams {
  /**
   * The shards of a stream a mapping starts on, and by asking, whether the
   * stream is there to be polled at all.
   *
   * A mapping reaches the rest of the shards by draining these.
   */
  shardIds(request: SimLambdaKinesisShardsRequest): Promise<readonly string[]>;

  /**
   * Read up to a batch of records from where a position left off on one shard.
   */
  read(
    request: SimLambdaKinesisShardReadRequest,
  ): Promise<SimLambdaKinesisStreamBatch>;

  /**
   * Watch a stream for the records put onto it.
   */
  watch(streamArn: string, watcher: SimLambdaEventSourceStreamWatcher): void;

  /**
   * Stop watching a stream.
   */
  unwatch(streamArn: string, watcher: SimLambdaEventSourceStreamWatcher): void;
}

/**
 * What a Kinesis request carries besides its command input.
 */
export interface SimLambdaKinesisCallerOptions {
  readonly caller: SimAwsCaller;
}
