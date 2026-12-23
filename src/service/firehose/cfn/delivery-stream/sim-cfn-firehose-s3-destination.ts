import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimFirehoseBufferingHintsInput } from "../../destination/sim-firehose-buffering-hints.js";
import { simFirehoseUnsimulatedCompressions } from "../../destination/sim-firehose-object-format.js";
import type { SimFirehoseS3DestinationInput } from "../../destination/sim-firehose-s3-destination.js";
import type { SimFirehoseEnabledSetting } from "../../destination/sim-firehose-s3-destination.types.js";
import { simCfnFirehoseProcessing } from "./sim-cfn-firehose-processing.js";
import { SimCfnFirehoseFields } from "./sim-cfn-firehose-fields.js";
import {
  sourceBackupPropertyName,
  unsimulatedDestinationPropertyReasons,
} from "./sim-cfn-firehose-delivery-stream-property-names.js";

/**
 * Read an S3 destination configuration out of a template.
 *
 * What the destination may say is decided by simulated Firehose, so a Bucket
 * ARN naming an Object or buffering hints outside the range Firehose allows are
 * refused by the command that reads them. What this reads is the shape: a field
 * that has to be a string or a number is checked for being one, since a
 * template that put an object where a Bucket ARN goes has made a mistake
 * CreateDeliveryStream cannot explain.
 *
 * The extended and the plain configuration arrive in the same shape, and so
 * does the source backup inside the extended one.
 *
 * A field this simulation gives no behaviour to is recorded against the
 * Resource and left out of the request.
 */
export function simCfnFirehoseS3Destination(
  resource: SimCfnResource,
  path: string,
  value: SimCfnTemplateValue,
): SimFirehoseS3DestinationInput {
  const fields = new SimCfnFirehoseFields(resource, path, value);

  fields.ignore(unsimulatedDestinationPropertyReasons);

  return {
    BucketARN: fields.text("BucketARN"),
    RoleARN: fields.text("RoleARN"),
    Prefix: fields.text("Prefix"),
    ErrorOutputPrefix: fields.text("ErrorOutputPrefix"),
    CustomTimeZone: fields.text("CustomTimeZone"),
    FileExtension: fields.text("FileExtension"),
    S3BackupMode: fields.text("S3BackupMode"),
    CompressionFormat: compressionFormat(fields),
    BufferingHints: bufferingHints(fields),
    DynamicPartitioningConfiguration: dynamicPartitioning(fields),
    ProcessingConfiguration: simCfnFirehoseProcessing(fields),
    S3BackupConfiguration: fields.nested(
      sourceBackupPropertyName,
      (backup, backupPath) =>
        simCfnFirehoseS3Destination(resource, backupPath, backup),
    ),
  };
}

/**
 * When the buffer is delivered, as the template declares it.
 */
function bufferingHints(
  fields: SimCfnFirehoseFields,
): SimFirehoseBufferingHintsInput | undefined {
  const hints = fields.group("BufferingHints");

  return (
    hints && {
      SizeInMBs: hints.number("SizeInMBs"),
      IntervalInSeconds: hints.number("IntervalInSeconds"),
    }
  );
}

function dynamicPartitioning(
  fields: SimCfnFirehoseFields,
): SimFirehoseEnabledSetting | undefined {
  const partitioning = fields.group("DynamicPartitioningConfiguration");

  partitioning?.ignore(
    new Map([["RetryOptions", "a failed delivery is not retried"]]),
  );

  return partitioning && { Enabled: partitioning.flag("Enabled") };
}

/**
 * How Objects are compressed. A compression this simulation does not have is
 * recorded, and the Objects are delivered as they are.
 */
function compressionFormat(fields: SimCfnFirehoseFields): string | undefined {
  const format = fields.text("CompressionFormat");

  if (format === undefined || !simFirehoseUnsimulatedCompressions.has(format)) {
    return format;
  }

  fields.ignore(
    new Map([
      [
        "CompressionFormat",
        `Objects are not compressed with ${format}, and are delivered ` +
          "UNCOMPRESSED",
      ],
    ]),
  );

  return undefined;
}
