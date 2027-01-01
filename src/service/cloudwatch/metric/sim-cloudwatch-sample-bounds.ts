import type { SimCloudWatchSample } from "./sim-cloudwatch-samples.js";

/**
 * One edge of the range a trimmed statistic reads, as a percentage of the
 * values or as a value.
 */
export interface SimCloudWatchSampleEdge {
  readonly value: number;
  readonly isPercentage: boolean;
}

export interface SimCloudWatchSampleBounds {
  readonly lower: SimCloudWatchSampleEdge | undefined;
  readonly upper: SimCloudWatchSampleEdge | undefined;
}

/**
 * A range of values, excluding its lowest value and including its highest.
 */
export interface SimCloudWatchSampleRange {
  readonly above: number;
  readonly upTo: number;
}

/**
 * Turn the edges a statistic names into values, reading a percentage off the
 * samples it applies to.
 */
export function resolveSimCloudWatchBounds(
  samples: readonly SimCloudWatchSample[],
  bounds: SimCloudWatchSampleBounds,
): SimCloudWatchSampleRange {
  const { lower, upper } = bounds;

  return {
    // Zero per cent trims nothing, so it leaves the range open rather than
    // excluding the smallest value.
    above:
      lower === undefined || (lower.isPercentage && lower.value === 0)
        ? -Infinity
        : valueAt(samples, lower),
    upTo: upper === undefined ? Infinity : valueAt(samples, upper),
  };
}

/**
 * The value an edge falls on.
 *
 * A percentage reads the smallest value at least that share of the samples are
 * no greater than, which is the nearest-rank percentile. Real CloudWatch
 * estimates one from a compressed distribution, so it can answer with a number
 * slightly away from any value published.
 */
function valueAt(
  samples: readonly SimCloudWatchSample[],
  edge: SimCloudWatchSampleEdge,
): number {
  if (!edge.isPercentage) {
    return edge.value;
  }

  const total = simCloudWatchSampleTotal(samples);
  const wanted = (edge.value * total) / 100;
  let seen = 0;

  for (const sample of samples) {
    seen += sample.count;

    if (seen >= wanted) {
      return sample.value;
    }
  }

  /* v8 ignore next -- the last sample always reaches a hundred per cent. */
  return NaN;
}

/**
 * How many measurements some samples hold between them.
 */
export function simCloudWatchSampleTotal(
  samples: readonly SimCloudWatchSample[],
): number {
  return samples.reduce((total, sample) => total + sample.count, 0);
}
