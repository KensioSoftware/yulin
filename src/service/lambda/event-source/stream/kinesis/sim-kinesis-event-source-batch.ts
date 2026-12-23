import type { SimLambdaKinesisStreamCommands } from "./sim-lambda-kinesis-stream-service.js";
import type {
  SimLambdaKinesisShardReadRequest,
  SimLambdaKinesisStreamBatch,
} from "./sim-lambda-kinesis-streams.js";

/**
 * What GetRecords answered, as the batch a mapping polls.
 *
 * A shard that has been split or merged ends. The read that reaches the end
 * hands back no iterator, and names the shards to read next.
 */
export function simKinesisEventSourceBatch(
  request: SimLambdaKinesisShardReadRequest,
  output: Awaited<ReturnType<SimLambdaKinesisStreamCommands["getRecords"]>>,
): SimLambdaKinesisStreamBatch {
  const { NextShardIterator: shardIterator } = output;

  return {
    records: output.Records,
    shardId: request.shardId,
    next:
      shardIterator === undefined
        ? { ...request.position }
        : { kind: "iterator", shardIterator },
    drained: shardIterator === undefined,
    childShards: output.ChildShards,
  };
}
