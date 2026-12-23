/**
 * Where a record of a transformation event was on its Kinesis stream.
 */
export interface SimFirehoseKinesisRecordMetadata {
  readonly sequenceNumber: string;
  readonly subsequenceNumber: number;
  readonly partitionKey: string;
  readonly shardId: string;
  readonly approximateArrivalTimestamp: number;
}

/**
 * One record of a transformation event, with its data in base64.
 */
export interface SimFirehoseTransformEventRecord {
  readonly recordId: string;
  readonly approximateArrivalTimestamp: number;
  readonly data: string;
  readonly kinesisRecordMetadata?: SimFirehoseKinesisRecordMetadata;
}

/**
 * The event a transformation function is invoked with.
 *
 * It is the shape `FirehoseTransformationEvent` has in `@types/aws-lambda`.
 */
export interface SimFirehoseTransformEvent {
  readonly invocationId: string;
  readonly deliveryStreamArn: string;
  readonly region: string;
  readonly sourceKinesisStreamArn?: string;
  readonly records: readonly SimFirehoseTransformEventRecord[];
}
