import { SimKinesisInvalidArgumentException } from "../error/sim-kinesis.error.js";
import type { SimKinesisStream } from "./sim-kinesis-stream.js";

/**
 * Which way a request moves how long a stream keeps a record.
 */
export type SimKinesisRetentionDirection = "increase" | "decrease";

/**
 * How long a stream keeps a record when nothing says otherwise.
 */
export const simKinesisDefaultRetentionHours = 24;

/**
 * The shortest retention real Kinesis accepts.
 */
export const simKinesisMinimumRetentionHours = 24;

/**
 * The longest retention real Kinesis accepts, which is 365 days.
 */
export const simKinesisMaximumRetentionHours = 8760;

/**
 * Read the retention a request asked for, refusing one outside the range real
 * Kinesis accepts.
 */
export function simKinesisRetentionHours(hours: number): number {
  if (
    !Number.isSafeInteger(hours) ||
    hours < simKinesisMinimumRetentionHours ||
    hours > simKinesisMaximumRetentionHours
  ) {
    throw new SimKinesisInvalidArgumentException(
      `RetentionPeriodHours ${hours} is outside the ` +
        `${simKinesisMinimumRetentionHours} to ` +
        `${simKinesisMaximumRetentionHours} hours Kinesis accepts`,
    );
  }

  return hours;
}

const millisecondsPerHour = 60 * 60 * 1000;

/**
 * The instant a stream's records have to be newer than to still be readable.
 *
 * Trimming is applied when a stream is read rather than scheduled, because it
 * is a pure function of the current time. Whatever a read finds is what the
 * retention window holds at the instant of that read, and nothing has to have
 * run in between for that to be true.
 */
export function simKinesisTrimPoint(now: Date, retentionHours: number): Date {
  return new Date(now.getTime() - retentionHours * millisecondsPerHour);
}

/**
 * Refuse a change that does not go the way the command asking for it goes.
 *
 * Real Kinesis wants the new period to be strictly more for an increase and
 * strictly less for a decrease, so asking for what the stream already keeps is
 * refused as well. A caller doing that has the wrong idea of what the stream is
 * set to, which is the mistake both commands exist to catch.
 */
export function assertSimKinesisRetentionDirection(
  stream: SimKinesisStream,
  hours: number,
  direction: SimKinesisRetentionDirection,
): void {
  const held = stream.retentionHours;
  const wrongWay = direction === "increase" ? hours <= held : hours >= held;

  if (wrongWay) {
    throw new SimKinesisInvalidArgumentException(
      `Cannot ${direction} the retention of stream ${stream.name} from ` +
        `${held} hours to ${hours}`,
    );
  }
}
