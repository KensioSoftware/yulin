import type { SimFirehoseRecord } from "../delivery/sim-firehose-record.js";

/**
 * The most bytes the records of one invocation take up in its payload. Lambda
 * accepts 6 MB for a synchronous invocation, and the rest is for what the
 * event carries around its records.
 */
const greatestPayload = 6 * 1024 * 1024 - 4096;

/**
 * More than an event writes about one record besides its data and its
 * partition key.
 */
const recordOverhead = 512;

/** The most bytes JSON takes to write one character of a partition key. */
const escapedCharacter = 6;

/**
 * The records waiting for a transformation function, as the batches it is
 * invoked with.
 *
 * A batch ends once it holds the size the processor buffers for. A read from a
 * Kinesis stream can bring many times that size at one instant, and Firehose
 * never sends a function more than Lambda accepts.
 */
export function simFirehoseTransformBatches(
  records: readonly SimFirehoseRecord[],
  sizeInBytes = Infinity,
): readonly (readonly SimFirehoseRecord[])[] {
  const batches: SimFirehoseRecord[][] = [];
  let held = Infinity;
  let payload = 0;

  for (const record of records) {
    const { byteLength } = record.data;
    const written = payloadBytesOf(record);

    if (held >= sizeInBytes || payload + written > greatestPayload) {
      batches.push([]);
      held = 0;
      payload = 0;
    }

    batches.at(-1)?.push(record);
    held += byteLength;
    payload += written;
  }

  return batches;
}

/**
 * The most bytes a record takes up in an event, with its data as base64.
 */
function payloadBytesOf({ data, kinesis }: SimFirehoseRecord): number {
  const partitionKeyLength = kinesis?.partitionKey.length ?? 0;

  return (
    Math.ceil(data.byteLength / 3) * 4 +
    partitionKeyLength * escapedCharacter +
    recordOverhead
  );
}
