import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimFirehoseObjectPrefixes } from "../prefix/sim-firehose-object-prefixes.js";
import { SimFirehoseProcessing } from "../processing/sim-firehose-processing.js";
import { SimFirehoseBufferingHints } from "./sim-firehose-buffering-hints.js";
import {
  requireSimFirehoseBucketArn,
  requireSimFirehoseRoleArn,
  simFirehoseBucketName,
} from "./sim-firehose-destination-arns.js";
import { assertNoSimFirehoseFormatConversion } from "./sim-firehose-format-conversion.js";
import { assertSimFirehosePartitionKeySource } from "./sim-firehose-partition-key-source.js";
import { SimFirehoseObjectFormat } from "./sim-firehose-object-format.js";
import { simFirehoseSourceBackup } from "./sim-firehose-source-backup.js";
import type { SimFirehoseS3DestinationInput } from "./sim-firehose-s3-destination.types.js";

export type {
  SimFirehosePlainS3DestinationInput,
  SimFirehoseS3DestinationInput,
} from "./sim-firehose-s3-destination.types.js";

/**
 * Where one delivery stream writes its buffers, and as whom.
 *
 * The Bucket is held by name rather than by ARN because a PutObject names a
 * Bucket. An S3 Bucket ARN carries no Account and no Region, so the name is all
 * the ARN has to give.
 */
export class SimFirehoseS3Destination {
  public readonly bucketName: string;
  public readonly bucketArn: string;
  public readonly roleArn: string;
  public readonly prefix: string;
  public readonly errorOutputPrefix: string | undefined;
  public readonly bufferingHints: SimFirehoseBufferingHints;

  /** The prefixes with their expressions, evaluated for each Object. */
  public readonly prefixes: SimFirehoseObjectPrefixes;

  /** How an Object's bytes are written. */
  public readonly format: SimFirehoseObjectFormat;

  /** What happens to a record before it is delivered. */
  public readonly processing: SimFirehoseProcessing;

  /**
   * Where every record goes as it arrived, for a destination with a source
   * backup.
   */
  public readonly backup: SimFirehoseS3Destination | undefined;

  /**
   * The configuration this was read from, which an UpdateDestination is merged
   * into and DescribeDeliveryStream reports. It is a copy, since a caller can
   * go on to change the one it sent.
   */
  public readonly input: SimFirehoseS3DestinationInput;

  constructor(
    input: SimFirehoseS3DestinationInput,
    scope: SimAwsAccountRegionScope,
  ) {
    const partitioned =
      input.DynamicPartitioningConfiguration?.Enabled === true;

    assertNoSimFirehoseFormatConversion(input);

    this.input = structuredClone(input);
    this.bucketArn = requireSimFirehoseBucketArn(input.BucketARN);
    this.bucketName = simFirehoseBucketName(this.bucketArn);
    this.roleArn = requireSimFirehoseRoleArn(input.RoleARN);
    this.prefix = input.Prefix ?? "";
    this.errorOutputPrefix = input.ErrorOutputPrefix;
    this.bufferingHints = new SimFirehoseBufferingHints(
      input.BufferingHints,
      partitioned,
    );
    this.prefixes = new SimFirehoseObjectPrefixes({
      prefix: input.Prefix,
      errorOutputPrefix: input.ErrorOutputPrefix,
      customTimeZone: input.CustomTimeZone,
      dynamicPartitioning: partitioned,
    });
    this.format = new SimFirehoseObjectFormat(
      input.CompressionFormat,
      input.FileExtension,
    );
    this.processing = new SimFirehoseProcessing(
      input.ProcessingConfiguration,
      scope,
    );

    assertSimFirehosePartitionKeySource(this.prefixes, this.processing);

    const backup = simFirehoseSourceBackup(input);

    this.backup = backup && new SimFirehoseS3Destination(backup, scope);
  }

  /**
   * Every Role this destination uses, which a caller has to be allowed to pass
   * to Firehose.
   */
  get roleArns(): readonly (string | undefined)[] {
    return [
      this.roleArn,
      this.processing.transform?.roleArn,
      this.backup?.roleArn,
    ];
  }
}
