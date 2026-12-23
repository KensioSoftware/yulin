import { randomUUID } from "node:crypto";

import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimFirehoseRecord } from "../delivery/sim-firehose-record.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import type {
  SimFirehoseTransformEvent,
  SimFirehoseTransformEventRecord,
} from "./sim-firehose-transform-event.types.js";

/**
 * The event a transformation function is invoked with.
 *
 * A delivery stream reading a Kinesis stream names it, and each of its records
 * says where on the stream it was.
 */
export function simFirehoseTransformEvent(
  deliveryStream: SimFirehoseDeliveryStream,
  scope: SimAwsAccountRegionScope,
  records: readonly SimFirehoseRecord[],
): SimFirehoseTransformEvent {
  const { source } = deliveryStream;

  return {
    invocationId: randomUUID(),
    deliveryStreamArn: deliveryStream.arn,
    region: scope.regionName,
    ...(source.kind === "kinesis-stream" && {
      sourceKinesisStreamArn: source.streamArn.value,
    }),
    records: records.map((record) => eventRecord(record)),
  };
}

function eventRecord(
  record: SimFirehoseRecord,
): SimFirehoseTransformEventRecord {
  const { recordId, data, arrivedAt, kinesis } = record;

  return {
    recordId,
    approximateArrivalTimestamp: arrivedAt.getTime(),
    data: Buffer.from(data).toString("base64"),
    ...(kinesis !== undefined && {
      kinesisRecordMetadata: {
        sequenceNumber: kinesis.sequenceNumber,
        subsequenceNumber: 0,
        partitionKey: kinesis.partitionKey,
        shardId: kinesis.shardId,
        approximateArrivalTimestamp: kinesis.arrivedAt.getTime(),
      },
    }),
  };
}
