import type { BackgroundScheduler } from "../../../../../util/background/background.js";
import type { SimKinesisSucceedingShard } from "../../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import type { SimLambdaFunctionLookup } from "../../../function/url/sim-lambda-function-lookup.js";
import type { SimLambdaEventSourceMapping } from "../../sim-lambda-event-source-mapping.js";
import type { SimLambdaEventSourceStart } from "../../sim-lambda-event-source-starting-position.js";
import type { SimLambdaKinesisEventSourceArn } from "../../stream/kinesis/sim-lambda-kinesis-event-source-arn.js";
import type { SimLambdaKinesisStreams } from "../../stream/kinesis/sim-lambda-kinesis-streams.js";
import { SimLambdaKinesisPolledShard } from "./sim-lambda-kinesis-polled-shard.js";
import { SimLambdaKinesisShardPoller } from "./sim-lambda-kinesis-shard-poller.js";
import { SimLambdaKinesisStreamDelivery } from "./sim-lambda-kinesis-stream-delivery.js";

/**
 * One mapping, and the stream it polls.
 */
export interface SimLambdaKinesisStreamPolling {
  readonly mapping: SimLambdaEventSourceMapping;
  readonly eventSourceArn: SimLambdaKinesisEventSourceArn;
  readonly functions: SimLambdaFunctionLookup;
  readonly kinesisStreams: SimLambdaKinesisStreams;
  readonly background: BackgroundScheduler;
}

/**
 * One shard of the stream, and how it is polled.
 */
interface SimLambdaKinesisShardPolling {
  readonly shardId: string;
  readonly roleArn: string;
  readonly start: SimLambdaEventSourceStart | undefined;
  readonly finished: (
    childShards: readonly SimKinesisSucceedingShard[],
  ) => void;
}

/**
 * A poller for one shard.
 *
 * Each gets its own shard to read and its own delivery, because the event a
 * function receives names the shard its records came from and each shard's
 * batches are answered for on their own.
 */
export function simLambdaKinesisShardPollerFor(
  stream: SimLambdaKinesisStreamPolling,
  { shardId, roleArn, start, finished }: SimLambdaKinesisShardPolling,
): SimLambdaKinesisShardPoller {
  const { mapping, eventSourceArn, kinesisStreams, background, functions } =
    stream;

  return new SimLambdaKinesisShardPoller({
    mapping,
    functions,
    background,
    start,
    finished,
    shard: new SimLambdaKinesisPolledShard({
      streams: kinesisStreams,
      streamArn: eventSourceArn.value,
      shardId,
      roleArn,
    }),
    delivery: new SimLambdaKinesisStreamDelivery({
      mapping,
      eventSourceArn,
      shardId,
      roleArn,
    }),
  });
}

/**
 * Where a mapping starts on a shard opened by a later reshard.
 *
 * That is the shard's first record. A mapping starting at an instant keeps to
 * it, since the reshard may have been before that instant.
 */
export function simLambdaStartAfterReshard(
  start: SimLambdaEventSourceStart | undefined,
): SimLambdaEventSourceStart {
  return start?.position === "AT_TIMESTAMP"
    ? start
    : { position: "TRIM_HORIZON" };
}
