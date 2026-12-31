import type { SimCloudWatchDatapoint } from "./sim-cloudwatch-datapoint.js";
import type { SimCloudWatchUnit } from "./sim-cloudwatch-unit.js";

/**
 * One value a gauge had, and the minute it had it in.
 */
export interface SimCloudWatchGaugeSample {
  /** The start of the minute, in milliseconds since the epoch. */
  readonly timestamp: number;

  readonly value: number;
}

/**
 * The instants a reader is asking a gauge about, in milliseconds since the
 * epoch. The start is included and the end is excluded.
 */
export interface SimCloudWatchGaugeRange {
  readonly startTime: number;
  readonly endTime: number;
}

/**
 * A level a simulated service can report for any minute that has passed.
 *
 * Real services publish a level such as a queue's depth every minute, whether
 * or not it changed. A simulation that did the same would run a task a minute
 * for each one, and a test advancing its clock by a week would wait for ten
 * thousand of them. A gauge works its samples out when the metric is read.
 */
export interface SimCloudWatchGauge {
  /** The samples falling in a range, in any order. */
  samplesWithin(
    range: SimCloudWatchGaugeRange,
  ): readonly SimCloudWatchGaugeSample[];

  /** The latest minute sampled, or undefined where there is none yet. */
  lastSampledAt(): number | undefined;
}

/**
 * A single value as the datapoint a metric holds.
 */
export function simCloudWatchSingleValue(
  timestamp: number,
  value: number,
  unit: SimCloudWatchUnit | undefined,
): SimCloudWatchDatapoint {
  return {
    timestamp,
    sampleCount: 1,
    sum: value,
    minimum: value,
    maximum: value,
    unit,
  };
}
