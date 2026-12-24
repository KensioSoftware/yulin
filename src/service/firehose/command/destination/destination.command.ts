import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type {
  SimFirehosePlainS3DestinationInput,
  SimFirehoseS3DestinationInput,
} from "../../destination/sim-firehose-s3-destination.types.js";

/**
 * The changes to an S3 destination an UpdateDestination request carries.
 *
 * It is the destination configuration with every field left out that should
 * stay as it is. The source backup goes under a name of its own.
 */
export interface SimFirehoseS3DestinationUpdate extends Omit<
  SimFirehoseS3DestinationInput,
  "S3BackupConfiguration"
> {
  readonly S3BackupUpdate?: SimFirehosePlainS3DestinationInput | undefined;
}

/**
 * Minimal structural sim Firehose UpdateDestination command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/firehose/command/UpdateDestinationCommand/
 */
export interface SimUpdateDestinationCommand {
  readonly input: SimUpdateDestinationCommandInput;
}

export interface SimUpdateDestinationCommandInput {
  readonly DeliveryStreamName?: string | undefined;
  readonly CurrentDeliveryStreamVersionId?: string | undefined;
  readonly DestinationId?: string | undefined;
  readonly ExtendedS3DestinationUpdate?:
    | SimFirehoseS3DestinationUpdate
    | undefined;
  readonly S3DestinationUpdate?: SimFirehoseS3DestinationUpdate | undefined;
}

export interface SimUpdateDestinationCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
