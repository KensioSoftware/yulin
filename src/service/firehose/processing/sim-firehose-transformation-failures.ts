import { SimFirehoseFailure } from "../failure/sim-firehose-failure.js";
import type { SimFirehoseFailures } from "../failure/sim-firehose-failures.js";

interface SimFirehoseTransformationFailureProperties {
  readonly deliveryStreamName: string;
  readonly functionArn: string;
  readonly recordCount: number;
  readonly roleArn: string;
  readonly errorCode: string;
  readonly error: unknown;
}

/**
 * One batch of records a transformation function did not process.
 *
 * The records themselves are delivered under the destination's error output
 * prefix, as they are on real Firehose. A single record the function marked
 * `ProcessingFailed` goes there too and is not one of these, since the function
 * did what it was asked.
 */
export class SimFirehoseTransformationFailure extends SimFirehoseFailure {
  public readonly functionArn: string;
  public readonly recordCount: number;

  /** The code each of the records is delivered with. */
  public readonly errorCode: string;

  constructor(properties: SimFirehoseTransformationFailureProperties) {
    super(properties);
    this.functionArn = properties.functionArn;
    this.recordCount = properties.recordCount;
    this.errorCode = properties.errorCode;
  }

  /**
   * How a batch that was not transformed reads on the console.
   */
  override get warning(): string {
    return (
      `Simulated Kinesis Data Firehose delivery stream ` +
      `${this.deliveryStreamName} could not transform ` +
      `${String(this.recordCount)} records with ${this.functionArn}: ` +
      `${this.errorCode}: ${this.reason}`
    );
  }
}

/**
 * The batches a simulated Firehose scope could not transform.
 */
export type SimFirehoseTransformationFailures =
  SimFirehoseFailures<SimFirehoseTransformationFailure>;
