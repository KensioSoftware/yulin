import type { SimFirehoseS3Destination } from "../../destination/sim-firehose-s3-destination.js";
import {
  type SimFirehoseDeliveryStream,
  simFirehoseDestinationId,
} from "../../stream/sim-firehose-delivery-stream.js";
import type {
  SimFirehoseDestinationDescription,
  SimFirehoseS3DestinationDescription,
} from "./stream.command.js";

/**
 * A delivery stream's destination, as DescribeDeliveryStream reports it.
 */
export function simFirehoseDestinationDescription(
  deliveryStream: SimFirehoseDeliveryStream,
): SimFirehoseDestinationDescription {
  const { destination } = deliveryStream;
  const { backup } = destination;
  const input = structuredClone(destination.input);

  return {
    DestinationId: simFirehoseDestinationId,
    ExtendedS3DestinationDescription: {
      ...s3Description(destination),
      CustomTimeZone: input.CustomTimeZone ?? "UTC",
      FileExtension: input.FileExtension,
      ProcessingConfiguration: input.ProcessingConfiguration,
      DynamicPartitioningConfiguration: input.DynamicPartitioningConfiguration,
      S3BackupMode: input.S3BackupMode ?? "Disabled",
      ...(backup !== undefined && {
        S3BackupDescription: s3Description(backup),
      }),
    },
  };
}

function s3Description(
  destination: SimFirehoseS3Destination,
): SimFirehoseS3DestinationDescription {
  const { bufferingHints } = destination;

  return {
    RoleARN: destination.roleArn,
    BucketARN: destination.bucketArn,
    Prefix: destination.prefix,
    ErrorOutputPrefix: destination.errorOutputPrefix,
    BufferingHints: {
      SizeInMBs: bufferingHints.sizeInMegabytes,
      IntervalInSeconds: bufferingHints.intervalInSeconds,
    },
    CompressionFormat: destination.format.compression,
  };
}
