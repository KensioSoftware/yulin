import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimFirehoseS3Destination } from "../destination/sim-firehose-s3-destination.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import {
  SimFirehoseDeliveryFailure,
  type SimFirehoseDeliveryFailures,
} from "./sim-firehose-delivery-failures.js";
import { simFirehoseObjectKey } from "./sim-firehose-object-key.js";
import type { SimFirehoseRecord } from "./sim-firehose-record.js";

/**
 * The narrow slice of simulated S3 that Firehose delivery needs.
 *
 * `SimS3` structurally implements this interface.
 */
export interface SimFirehoseObjectDestination {
  putObject(
    command: { input: { Bucket: string; Key: string; Body: Uint8Array } },
    options?: { caller: SimAwsCaller },
  ): Promise<unknown>;
}

interface SimFirehoseObjectWriterProperties {
  readonly s3: SimFirehoseObjectDestination;
  readonly failures: SimFirehoseDeliveryFailures;
}

/**
 * The records of one Object, and where the Object goes.
 */
export interface SimFirehoseObject {
  readonly destination: SimFirehoseS3Destination;
  readonly prefix: string;
  readonly records: readonly SimFirehoseRecord[];
  readonly deliveredAt: Date;
}

/**
 * Writes a flushed buffer into its destination Bucket.
 *
 * The write goes through the simulated S3 PutObject as the destination's
 * `RoleARN`, so simulated IAM applies to it exactly as `s3:PutObject`
 * authorization applies on real AWS. A role that cannot write to the Bucket
 * fails the delivery here.
 *
 * A failed delivery is recorded and swallowed. Real Firehose has already
 * answered the `PutRecord` that put the record in this buffer, and there is no
 * caller left to raise at.
 */
export class SimFirehoseObjectWriter {
  private readonly s3: SimFirehoseObjectDestination;
  private readonly failures: SimFirehoseDeliveryFailures;

  constructor(properties: SimFirehoseObjectWriterProperties) {
    this.s3 = properties.s3;
    this.failures = properties.failures;
  }

  /**
   * Write one Object, under a key stamped with the instant it was delivered.
   *
   * The records are concatenated with nothing between them. A producer that
   * wants its records to arrive as lines ends each one with a newline, or has
   * the destination append one.
   */
  async write(
    deliveryStream: SimFirehoseDeliveryStream,
    object: SimFirehoseObject,
  ): Promise<void> {
    const { destination, records } = object;
    const { name } = deliveryStream;
    const body = Uint8Array.from(
      Buffer.concat(records.map((record) => record.data)),
    );
    const key = simFirehoseObjectKey({
      prefix: object.prefix,
      deliveryStreamName: name,
      versionId: deliveryStream.versionId,
      deliveredAt: destination.prefixes.wallClockAt(object.deliveredAt),
      suffix: destination.format.keySuffix,
    });

    try {
      await this.s3.putObject(
        {
          input: {
            Bucket: destination.bucketName,
            Key: key,
            Body: destination.format.encode(body),
          },
        },
        { caller: { kind: "arn", arn: destination.roleArn } },
      );
    } catch (error) {
      this.failures.record(
        new SimFirehoseDeliveryFailure({
          deliveryStreamName: name,
          bucketName: destination.bucketName,
          objectKey: key,
          recordCount: records.length,
          roleArn: destination.roleArn,
          error,
        }),
      );
    }
  }
}
