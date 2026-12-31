import {
  type SimCloudWatchSampleRange,
  simCloudWatchSampleTotal,
} from "./sim-cloudwatch-sample-bounds.js";
import type { SimCloudWatchSample } from "./sim-cloudwatch-samples.js";

type SimCloudWatchSampleReader = (
  samples: readonly SimCloudWatchSample[],
  range: SimCloudWatchSampleRange,
) => number | undefined;

/**
 * What each form of extended statistic makes of the values in its range.
 */
export const simCloudWatchSampleReaders = {
  /** The percentile, which is where the range ends. */
  p: (_samples, range) => range.upTo,

  /** The trimmed mean. */
  tm: (samples, range) => mean(within(samples, range)),

  /** The trimmed count. */
  tc: (samples, range) => simCloudWatchSampleTotal(within(samples, range)),

  /** The trimmed sum. */
  ts: (samples, range) => sum(within(samples, range)),

  /** The winsorized mean, which moves a value outside the range to its edge. */
  wm: (samples, { above, upTo }) =>
    mean(
      samples.map(({ value, count }) => ({
        value: Math.min(Math.max(value, above), upTo),
        count,
      })),
    ),

  /** The percentile rank, as a percentage of every value. */
  pr: (samples, range) =>
    (simCloudWatchSampleTotal(within(samples, range)) * 100) /
    simCloudWatchSampleTotal(samples),
} as const satisfies Readonly<Record<string, SimCloudWatchSampleReader>>;

function within(
  samples: readonly SimCloudWatchSample[],
  { above, upTo }: SimCloudWatchSampleRange,
): readonly SimCloudWatchSample[] {
  return samples.filter(({ value }) => value > above && value <= upTo);
}

function sum(samples: readonly SimCloudWatchSample[]): number {
  return samples.reduce((total, { value, count }) => total + value * count, 0);
}

function mean(samples: readonly SimCloudWatchSample[]): number | undefined {
  return samples.length === 0
    ? undefined
    : sum(samples) / simCloudWatchSampleTotal(samples);
}
