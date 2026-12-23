import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimFirehoseTransformer } from "../processing/sim-firehose-transformer.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import { SimFirehoseDeliveryPipeline } from "./sim-firehose-delivery-pipeline.js";
import type { SimFirehoseObjectWriter } from "./sim-firehose-object-writer.js";
import type {
  SimFirehoseKinesisPlace,
  SimFirehoseRecord,
} from "./sim-firehose-record.js";

interface SimFirehoseDeliveryProperties {
  readonly background: BackgroundScheduler;
  readonly writer: SimFirehoseObjectWriter;
  readonly transformer: SimFirehoseTransformer;
}

/**
 * A record as it reaches a delivery stream.
 */
export interface SimFirehoseArrival {
  readonly recordId: string;
  readonly data: Uint8Array;
  readonly kinesis?: SimFirehoseKinesisPlace | undefined;
}

/**
 * What every delivery stream in a scope is holding, and where it goes.
 */
export class SimFirehoseDelivery {
  private readonly properties: SimFirehoseDeliveryProperties;
  private readonly pipelines = new Map<
    SimFirehoseDeliveryStream,
    SimFirehoseDeliveryPipeline
  >();

  constructor(properties: SimFirehoseDeliveryProperties) {
    this.properties = properties;
  }

  /**
   * Take a record onto a delivery stream.
   *
   * The bytes are copied, so a producer reusing its array afterwards changes
   * nothing that was already put.
   */
  accept(
    deliveryStream: SimFirehoseDeliveryStream,
    arrival: SimFirehoseArrival,
  ): void {
    const pipeline =
      this.pipelines.get(deliveryStream) ??
      new SimFirehoseDeliveryPipeline({ ...this.properties, deliveryStream });
    const record: SimFirehoseRecord = {
      ...arrival,
      data: Uint8Array.from(arrival.data),
      arrivedAt: this.properties.background.now(),
    };

    this.pipelines.set(deliveryStream, pipeline);
    pipeline.accept(record);
  }

  /**
   * Stop a deleted delivery stream delivering.
   *
   * Real Firehose delivers whatever a deleted delivery stream was holding
   * before it goes. Nothing here does, because the Object would land after the
   * delivery stream it names has gone and a test would have no way to expect
   * it.
   */
  forget(deliveryStream: SimFirehoseDeliveryStream): void {
    this.pipelines.get(deliveryStream)?.discard();
    this.pipelines.delete(deliveryStream);
  }
}
