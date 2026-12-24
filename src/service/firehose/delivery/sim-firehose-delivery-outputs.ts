import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import {
  SimFirehoseBuffer,
  type SimFirehoseBufferBounds,
} from "./sim-firehose-buffer.js";
import {
  simFirehoseBackupOutput,
  simFirehoseErrorOutput,
  type SimFirehoseOutput,
  simFirehoseOutputObject,
  simFirehoseRecordOutput,
} from "./sim-firehose-output.js";
import type { SimFirehoseObjectWriter } from "./sim-firehose-object-writer.js";
import {
  type SimFirehoseFailedRecord,
  simFirehoseFailedRecordLine,
  type SimFirehoseRecord,
} from "./sim-firehose-record.js";

interface SimFirehoseDeliveryOutputsProperties {
  readonly deliveryStream: SimFirehoseDeliveryStream;
  readonly background: BackgroundScheduler;
  readonly writer: SimFirehoseObjectWriter;
}

/**
 * The buffers one delivery stream writes Objects from.
 *
 * Delivered records, failed records and backed up source records never share
 * an Object, so each has a buffer of its own. Dynamic partitioning gives the
 * delivered records one for every set of partition keys. All of them are held
 * to the buffering hints of the destination they are written to.
 */
export class SimFirehoseDeliveryOutputs {
  readonly #properties: SimFirehoseDeliveryOutputsProperties;
  readonly #buffers = new Map<string, SimFirehoseBuffer>();

  constructor(properties: SimFirehoseDeliveryOutputsProperties) {
    this.#properties = properties;
  }

  /**
   * Take a record that is ready to deliver.
   */
  deliver(record: SimFirehoseRecord): void {
    this.#add(
      record,
      simFirehoseRecordOutput(this.#properties.deliveryStream, record),
    );
  }

  /**
   * Take a record that could not be processed.
   */
  fail(record: SimFirehoseFailedRecord): void {
    this.#add(
      simFirehoseFailedRecordLine(record),
      simFirehoseErrorOutput(this.#properties.deliveryStream),
    );
  }

  /**
   * Take a record as it arrived, where the destination backs those up.
   */
  backUp(record: SimFirehoseRecord): void {
    const { deliveryStream } = this.#properties;

    if (deliveryStream.destination.backup !== undefined) {
      this.#add(record, simFirehoseBackupOutput(deliveryStream));
    }
  }

  /**
   * Drop everything held.
   */
  discard(): void {
    for (const buffer of this.#buffers.values()) {
      buffer.discard();
    }
  }

  #add(record: SimFirehoseRecord, output: SimFirehoseOutput): void {
    const buffer = this.#buffers.get(output.name) ?? this.#bufferFor(output);

    this.#buffers.set(output.name, buffer);
    buffer.add(record);
  }

  /**
   * A buffer writing to one output.
   */
  #bufferFor(output: SimFirehoseOutput): SimFirehoseBuffer {
    const { background, writer, deliveryStream } = this.#properties;

    return new SimFirehoseBuffer({
      background,
      bounds: (): SimFirehoseBufferBounds =>
        (output.destination() ?? deliveryStream.destination).bufferingHints,
      flush: async (records): Promise<void> => {
        const now = background.now();
        const object = simFirehoseOutputObject(output, records, now);

        if (object !== undefined) {
          await writer.write(deliveryStream, object);
        }
      },
    });
  }
}
