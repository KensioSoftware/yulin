import type { SimFirehoseProcessingConfiguration } from "../processing/sim-firehose-processing.command.js";
import type { SimFirehoseBufferingHintsInput } from "./sim-firehose-buffering-hints.js";

/**
 * A setting this simulation reads only to see whether it is switched on.
 */
export interface SimFirehoseEnabledSetting {
  readonly Enabled?: boolean | undefined;
}

/**
 * The fields of an S3 destination that say where an Object goes and what it
 * holds, which the plain and the extended form and a source backup all have.
 */
export interface SimFirehosePlainS3DestinationInput {
  readonly BucketARN?: string | undefined;
  readonly RoleARN?: string | undefined;
  readonly Prefix?: string | undefined;
  readonly ErrorOutputPrefix?: string | undefined;
  readonly BufferingHints?: SimFirehoseBufferingHintsInput | undefined;
  readonly CompressionFormat?: string | undefined;
}

/**
 * An S3 destination as a CreateDeliveryStream request carries it.
 *
 * Both the extended and the plain form arrive in this shape, and only the
 * extended one carries the fields declared here.
 */
export interface SimFirehoseS3DestinationInput extends SimFirehosePlainS3DestinationInput {
  readonly CustomTimeZone?: string | undefined;
  readonly FileExtension?: string | undefined;
  readonly ProcessingConfiguration?:
    | SimFirehoseProcessingConfiguration
    | undefined;
  readonly DynamicPartitioningConfiguration?:
    | SimFirehoseEnabledSetting
    | undefined;
  readonly DataFormatConversionConfiguration?:
    | SimFirehoseEnabledSetting
    | undefined;
  readonly S3BackupMode?: string | undefined;
  readonly S3BackupConfiguration?:
    | SimFirehosePlainS3DestinationInput
    | undefined;
}
