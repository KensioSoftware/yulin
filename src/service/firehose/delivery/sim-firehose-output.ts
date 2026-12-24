import type { SimFirehoseS3Destination } from "../destination/sim-firehose-s3-destination.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import type { SimFirehoseObject } from "./sim-firehose-object-writer.js";
import {
  simFirehoseProcessingFailed,
  type SimFirehoseRecord,
} from "./sim-firehose-record.js";

/**
 * Where one kind of record goes: the destination, and the prefix for an Object
 * of the records given.
 *
 * The destination is read when it is asked for, so records held across an
 * UpdateDestination go where the delivery stream points by then.
 */
export interface SimFirehoseOutput {
  /** What keeps the records of one output out of the Objects of another. */
  readonly name: string;
  readonly destination: () => SimFirehoseS3Destination | undefined;
  readonly prefix: (
    destination: SimFirehoseS3Destination,
    records: readonly SimFirehoseRecord[],
  ) => string;
}

/**
 * The output of a record ready to deliver, which is one for each set of values
 * of the partition keys the prefix takes.
 *
 * A partitioned record keeps the prefix it was sorted under. After an
 * UpdateDestination the prefix can take other keys, and records sorted by the
 * old ones may not agree on those.
 */
export function simFirehoseRecordOutput(
  deliveryStream: SimFirehoseDeliveryStream,
  record: SimFirehoseRecord,
): SimFirehoseOutput {
  const { partitionKeys = {} } = record;
  const keys = new Map(Object.entries(partitionKeys));
  const { versionId, destination: sortedFor } = deliveryStream;
  const required = sortedFor.prefixes.requiredPartitionKeys;
  const isPartitioned = required.length > 0;

  return {
    name: isPartitioned
      ? JSON.stringify([versionId, ...required.map((key) => keys.get(key))])
      : "records",
    destination: () => deliveryStream.destination,
    prefix: (destination, records) =>
      (isPartitioned ? sortedFor : destination).prefixes.forRecords(
        oldestArrival(records),
        partitionKeys,
      ),
  };
}

/**
 * The output of records that could not be processed.
 */
export function simFirehoseErrorOutput(
  deliveryStream: SimFirehoseDeliveryStream,
): SimFirehoseOutput {
  return {
    name: simFirehoseProcessingFailed,
    destination: () => deliveryStream.destination,
    prefix: (destination, records) =>
      destination.prefixes.forErrors(
        oldestArrival(records),
        simFirehoseProcessingFailed,
      ),
  };
}

/**
 * The output of records backed up as they arrived.
 */
export function simFirehoseBackupOutput(
  deliveryStream: SimFirehoseDeliveryStream,
): SimFirehoseOutput {
  return {
    name: "source",
    destination: () => deliveryStream.destination.backup,
    prefix: (destination, records) =>
      destination.prefixes.forRecords(oldestArrival(records), {}),
  };
}

/**
 * When the oldest record of an Object arrived, which is the instant its prefix
 * is dated from.
 */
function oldestArrival(records: readonly SimFirehoseRecord[]): Date {
  let oldest = Infinity;

  for (const { arrivedAt } of records) {
    oldest = Math.min(oldest, arrivedAt.getTime());
  }

  return new Date(oldest);
}

/**
 * One Object of an output's records. An output whose destination has gone, as a
 * source backup can, has nowhere to write them.
 */
export function simFirehoseOutputObject(
  output: SimFirehoseOutput,
  records: readonly SimFirehoseRecord[],
  deliveredAt: Date,
): SimFirehoseObject | undefined {
  const destination = output.destination();

  return (
    destination && {
      destination,
      records,
      prefix: output.prefix(destination, records),
      deliveredAt,
    }
  );
}
