/**
 * Where a record read off a Kinesis stream was on it.
 */
export interface SimFirehoseKinesisPlace {
  readonly shardId: string;
  readonly sequenceNumber: string;
  readonly partitionKey: string;
  readonly arrivedAt: Date;
}

/**
 * One record a delivery stream has taken and not yet delivered.
 */
export interface SimFirehoseRecord {
  /**
   * What the record is named by, which `PutRecord` answers with and a
   * transformation function has to answer with too.
   */
  readonly recordId: string;
  readonly data: Uint8Array;
  readonly arrivedAt: Date;

  /** Where it was read from, on a delivery stream with a Kinesis source. */
  readonly kinesis?: SimFirehoseKinesisPlace | undefined;

  /** The partition keys a transformation gave it. */
  readonly partitionKeys?: Readonly<Record<string, string>> | undefined;
}

/**
 * One record that could not be processed, and why.
 */
export interface SimFirehoseFailedRecord extends SimFirehoseRecord {
  readonly attempts: number;
  readonly errorCode: string;
  readonly errorMessage: string;
  readonly endedAt: Date;
  readonly functionArn: string | undefined;
}

/**
 * The error output type of a record a transformation could not process.
 */
export const simFirehoseProcessingFailed = "processing-failed";

/**
 * One line of an Object of failed records, in the shape Firehose documents.
 */
export function simFirehoseFailedRecordLine(
  record: SimFirehoseFailedRecord,
): SimFirehoseRecord {
  const line = JSON.stringify({
    attemptsMade: record.attempts,
    arrivalTimestamp: record.arrivedAt.getTime(),
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    attemptEndingTimestamp: record.endedAt.getTime(),
    rawData: Buffer.from(record.data).toString("base64"),
    lambdaARN: record.functionArn,
  });

  return {
    recordId: record.recordId,
    data: new TextEncoder().encode(`${line}\n`),
    arrivedAt: record.arrivedAt,
  };
}
