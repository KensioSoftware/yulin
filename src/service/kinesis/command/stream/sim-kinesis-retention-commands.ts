import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import {
  assertSimKinesisRetentionDirection,
  simKinesisRetentionHours,
  type SimKinesisRetentionDirection,
} from "../../stream/sim-kinesis-retention.js";
import type { SimKinesisRequestOptions } from "../sim-kinesis-request-options.js";
import type { SimKinesisStreamAccess } from "../sim-kinesis-stream-access.js";
import type {
  SimDecreaseStreamRetentionPeriodCommand,
  SimIncreaseStreamRetentionPeriodCommand,
  SimStreamRetentionPeriodCommandOutput,
} from "./stream.command.js";

interface SimKinesisRetentionCommandsProperties {
  readonly access: SimKinesisStreamAccess;
  readonly background: BackgroundScheduler;
}

/**
 * The commands that move how long a stream keeps a record.
 *
 * They are two commands rather than one because real Kinesis refuses the wrong
 * direction: increasing to less than the stream already keeps, or decreasing to
 * more, is a mistake about what the caller believed the stream was set to.
 */
export class SimKinesisRetentionCommands {
  private readonly properties: SimKinesisRetentionCommandsProperties;

  constructor(properties: SimKinesisRetentionCommandsProperties) {
    this.properties = properties;
  }

  /**
   * Keep records for longer than the stream keeps them now.
   */
  increase(
    { input }: SimIncreaseStreamRetentionPeriodCommand,
    options?: SimKinesisRequestOptions,
  ): SimStreamRetentionPeriodCommandOutput {
    return this.change(
      "kinesis:IncreaseStreamRetentionPeriod",
      "increase",
      input,
      options,
    );
  }

  /**
   * Keep records for less time than the stream keeps them now.
   *
   * A record already older than the new window is gone from the next read,
   * since retention is applied when a stream is read.
   */
  decrease(
    { input }: SimDecreaseStreamRetentionPeriodCommand,
    options?: SimKinesisRequestOptions,
  ): SimStreamRetentionPeriodCommandOutput {
    return this.change(
      "kinesis:DecreaseStreamRetentionPeriod",
      "decrease",
      input,
      options,
    );
  }

  /**
   * Move the retention of the stream a request names.
   *
   * What the period it had has already outlived goes first, since a longer one
   * brings none of it back.
   */
  private change(
    action: string,
    direction: SimKinesisRetentionDirection,
    input: SimIncreaseStreamRetentionPeriodCommand["input"],
    options: SimKinesisRequestOptions | undefined,
  ): SimStreamRetentionPeriodCommandOutput {
    const { access, background } = this.properties;
    const stream = access.require(action, input, options);
    const hours = requiredHours(input.RetentionPeriodHours);

    assertSimKinesisRetentionDirection(stream, hours, direction);
    stream.applyRetention(background.now());
    stream.setRetentionHours(hours);

    return { $metadata: {} };
  }
}

/**
 * The retention a request has to carry, in the range Kinesis accepts.
 */
function requiredHours(hours: number | undefined): number {
  if (hours === undefined) {
    throw new SimKinesisInvalidArgumentException(
      "RetentionPeriodHours is required to change how long a stream keeps a " +
        "record",
    );
  }

  return simKinesisRetentionHours(hours);
}
