import type { BackgroundScheduler } from "../../../util/background/background.js";
import { simFirehoseTransformBatches } from "../processing/sim-firehose-transform-batches.js";
import { simFirehoseMissingPartitionKey } from "../processing/sim-firehose-transform-error.js";
import type { SimFirehoseTransformer } from "../processing/sim-firehose-transformer.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import {
  SimFirehoseBuffer,
  type SimFirehoseBufferBounds,
} from "./sim-firehose-buffer.js";
import { SimFirehoseDeliveryOutputs } from "./sim-firehose-delivery-outputs.js";
import type { SimFirehoseObjectWriter } from "./sim-firehose-object-writer.js";
import type { SimFirehoseRecord } from "./sim-firehose-record.js";

interface SimFirehoseDeliveryPipelineProperties {
  readonly deliveryStream: SimFirehoseDeliveryStream;
  readonly background: BackgroundScheduler;
  readonly writer: SimFirehoseObjectWriter;
  readonly transformer: SimFirehoseTransformer;
}

/**
 * The way one delivery stream's records take from arriving to an S3 Object.
 *
 * A destination with a transformation function buffers for the function first.
 * What the function gives back joins the buffer for the Bucket, so the two
 * waits follow one another as they do on real Firehose. Without a function a
 * record goes straight to the second.
 */
export class SimFirehoseDeliveryPipeline {
  readonly #properties: SimFirehoseDeliveryPipelineProperties;
  readonly #outputs: SimFirehoseDeliveryOutputs;
  readonly #intake: SimFirehoseBuffer;
  #isDiscarded = false;

  constructor(properties: SimFirehoseDeliveryPipelineProperties) {
    const { deliveryStream, background } = properties;

    this.#properties = properties;
    this.#outputs = new SimFirehoseDeliveryOutputs(properties);
    this.#intake = new SimFirehoseBuffer({
      background,
      bounds: (): SimFirehoseBufferBounds =>
        deliveryStream.destination.processing.transform ??
        deliveryStream.destination.bufferingHints,
      flush: async (records): Promise<void> => {
        await this.#transform(records);
      },
    });
  }

  /**
   * Take a record that has arrived.
   */
  accept(record: SimFirehoseRecord): void {
    this.#outputs.backUp(record);

    if (this.#destination.processing.transform === undefined) {
      this.#deliver(record);
    } else {
      this.#intake.add(record);
    }
  }

  /**
   * Drop every record held, and whatever a transformation under way answers.
   */
  discard(): void {
    this.#isDiscarded = true;
    this.#intake.discard();
    this.#outputs.discard();
  }

  get #destination(): SimFirehoseDeliveryStream["destination"] {
    return this.#properties.deliveryStream.destination;
  }

  /**
   * Put records through the function a batch at a time, and send on what it
   * gives back.
   *
   * An UpdateDestination can take the function away while records wait for it,
   * and those are delivered as they are.
   */
  async #transform(records: readonly SimFirehoseRecord[]): Promise<void> {
    const size = this.#destination.processing.transform?.sizeInBytes;

    for (const batch of simFirehoseTransformBatches(records, size)) {
      // oxlint-disable-next-line no-await-in-loop -- batches are delivered in the order they arrived
      await this.#transformBatch(batch);
    }
  }

  async #transformBatch(records: readonly SimFirehoseRecord[]): Promise<void> {
    const { deliveryStream, transformer } = this.#properties;
    const { transform } = this.#destination.processing;
    const { delivered, failed } =
      transform === undefined
        ? { delivered: records, failed: [] }
        : await transformer.transform(deliveryStream, transform, records);

    if (this.#isDiscarded) {
      return;
    }

    for (const record of delivered) {
      this.#deliver(record);
    }

    for (const record of failed) {
      this.#outputs.fail(record);
    }
  }

  /**
   * Send a record to the Bucket, or to the failed ones when it has no value for
   * a partition key the prefix takes.
   */
  #deliver(record: SimFirehoseRecord): void {
    const { prefixes, processing } = this.#destination;

    if (prefixes.lacksPartitionKey(record.partitionKeys)) {
      this.#outputs.fail({
        ...record,
        ...simFirehoseMissingPartitionKey,
        attempts: 1,
        endedAt: this.#properties.background.now(),
        functionArn: processing.transform?.functionArn,
      });

      return;
    }

    const data = [record.data, Buffer.from(processing.delimiter)];

    this.#outputs.deliver({
      ...record,
      data: Uint8Array.from(Buffer.concat(data)),
    });
  }
}
