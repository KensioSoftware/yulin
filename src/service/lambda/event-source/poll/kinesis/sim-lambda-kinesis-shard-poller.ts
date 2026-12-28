import type { SimKinesisSucceedingShard } from "../../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import type { SimLambdaEventSourceStart } from "../../sim-lambda-event-source-starting-position.js";
import { processSimLambdaStreamBatch } from "../sim-lambda-stream-batch-processing.js";
import type { BackgroundScheduler } from "../../../../../util/background/background.js";
import type { SimLambdaFunctionLookup } from "../../../function/url/sim-lambda-function-lookup.js";
import type { SimLambdaEventSourceMapping } from "../../sim-lambda-event-source-mapping.js";
import { simLambdaEventSourceFunction } from "../sim-lambda-event-source-function.js";
import {
  type SimLambdaEventSourcePolls,
  SimLambdaEventSourcePollTurn,
} from "../sim-lambda-event-source-poll-turn.js";
import { SimLambdaStreamProgress } from "../sim-lambda-stream-progress.js";
import type { SimLambdaKinesisPolledShard } from "./sim-lambda-kinesis-polled-shard.js";
import type { SimLambdaKinesisStreamDelivery } from "./sim-lambda-kinesis-stream-delivery.js";

interface SimLambdaKinesisShardPollerProperties {
  readonly mapping: SimLambdaEventSourceMapping;
  readonly functions: SimLambdaFunctionLookup;
  readonly shard: SimLambdaKinesisPolledShard;
  readonly delivery: SimLambdaKinesisStreamDelivery;
  readonly background: BackgroundScheduler;

  /**
   * Where a shard other than the first ones starts. The first ones start where
   * the mapping does.
   */
  readonly start?: SimLambdaEventSourceStart | undefined;

  /**
   * What to do once every record on the shard has been dealt with, which only
   * happens to a shard that has been split or merged.
   */
  readonly finished: (
    childShards: readonly SimKinesisSucceedingShard[],
  ) => void;
}

/**
 * Polls one shard of one mapping's Kinesis stream and invokes its function.
 *
 * A shard is what a stream mapping actually reads, and real Lambda runs one
 * processor per shard: each keeps its own place, delivers its own batches, and
 * backs off on its own when a batch fails. That is why the checkpoint, the
 * retry backoff and the turn all live here rather than on the stream poller
 * above, which owns one of these per shard.
 *
 * Nothing else may read this shard while a delivery is in flight. A read record
 * stays where it is, unlike a received message, so a second poll overlapping
 * the first would hand the same records to the function twice.
 */
export class SimLambdaKinesisShardPoller implements SimLambdaEventSourcePolls {
  private readonly properties: SimLambdaKinesisShardPollerProperties;
  private readonly progress: SimLambdaStreamProgress;
  private readonly turn = new SimLambdaEventSourcePollTurn(this);

  constructor(properties: SimLambdaKinesisShardPollerProperties) {
    this.properties = properties;
    this.progress = new SimLambdaStreamProgress({
      ...properties,
      poll: async (): Promise<void> => {
        await this.turn.take();
      },
    });
  }

  /** Poll this shard as soon as the simulation gets to it. */
  pollNow(): void {
    this.progress.pollNow();
  }

  /** Stop polling this shard. */
  stop(): void {
    this.properties.delivery.stop();
  }

  /**
   * Note a record put onto the stream, which counts only while this shard is
   * mid-delivery.
   */
  noteRecordWritten(): void {
    this.properties.delivery.noteRecordWritten();
  }

  /**
   * Read one batch off this shard, deliver it, and decide what happens next.
   *
   * Only ever called through the turn, which is what keeps two polls from
   * reading the same records.
   *
   * A refused shard polls no further. Its checkpoint stayed where the refused
   * delivery found it, and reading on from there would deliver those records
   * again.
   */
  async poll(): Promise<void> {
    const { progress } = this;
    const { mapping, functions, shard, delivery, finished } = this.properties;
    const simFunction = simLambdaEventSourceFunction(
      functions,
      mapping,
      delivery.stopped,
    );

    if (simFunction === undefined) {
      return;
    }

    // Reading is done as the function's execution role, as on real Lambda, so
    // simulated IAM decides whether this mapping may read its stream.
    const batch = await shard.read(
      progress.position,
      progress.batchSizeWithin(mapping.batchSize),
    );

    await processSimLambdaStreamBatch({
      batch,
      progress,
      simFunction,
      times: (records) => delivery.times(records),
      deliver: async (records) => await delivery.to(simFunction, records),
    });

    // Moving on to where the batch left off is how the mapping says it is done
    // with the batch. A batch to be tried again leaves it somewhere else.
    if (batch.drained && progress.position === batch.next) {
      finished(batch.childShards ?? []);
    }
  }
}
