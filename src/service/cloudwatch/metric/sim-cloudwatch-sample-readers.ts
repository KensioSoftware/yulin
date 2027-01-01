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
  p: (_samples, range) => range.highest,

  /** The trimmed mean. */
  tm: (_samples, range) => mean(range.within),

  /** The trimmed count. */
  tc: (_samples, range) => simCloudWatchSampleTotal(range.within),

  /** The trimmed sum. */
  ts: (_samples, range) => sum(range.within),

  /** The winsorized mean, which moves a value outside the range to its edge. */
  wm: (samples, { lowest, highest }) =>
    mean(
      samples.map(({ value, count }) => ({
        value: Math.min(Math.max(value, lowest), highest),
        count,
      })),
    ),

  /** The percentile rank, as a percentage of every value. */
  pr: (samples, range) =>
    (simCloudWatchSampleTotal(range.within) * 100) /
    simCloudWatchSampleTotal(samples),
} as const satisfies Readonly<Record<string, SimCloudWatchSampleReader>>;

function sum(samples: readonly SimCloudWatchSample[]): number {
  return samples.reduce((total, { value, count }) => total + value * count, 0);
}

function mean(samples: readonly SimCloudWatchSample[]): number | undefined {
  return samples.length === 0
    ? undefined
    : sum(samples) / simCloudWatchSampleTotal(samples);
}
