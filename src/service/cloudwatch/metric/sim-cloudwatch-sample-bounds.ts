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
 * The part of some samples a statistic reads, and the values at its edges.
 */
export interface SimCloudWatchSampleRange {
  readonly lowest: number;
  readonly highest: number;
  readonly within: readonly SimCloudWatchSample[];
}

/**
 * Find the samples between the edges a statistic names.
 */
export function resolveSimCloudWatchBounds(
  samples: readonly SimCloudWatchSample[],
  bounds: SimCloudWatchSampleBounds,
): SimCloudWatchSampleRange {
  const { lower, upper } = bounds;
  const lowest = lower === undefined ? -Infinity : valueAt(samples, lower);
  const highest = upper === undefined ? Infinity : valueAt(samples, upper);

  return {
    lowest,
    highest,
    within:
      (lower ?? upper)?.isPercentage === true
        ? share(samples, lower?.value ?? 0, upper?.value ?? 100)
        : samples.filter(({ value }) => value > lowest && value <= highest),
  };
}

/**
 * The samples between two percentages of the whole, counted from the smallest.
 *
 * A value measured many times can cross an edge. It keeps the part of its count
 * inside the range, so the middle half of one repeated value is that value.
 */
function share(
  samples: readonly SimCloudWatchSample[],
  from: number,
  to: number,
): readonly SimCloudWatchSample[] {
  const total = simCloudWatchSampleTotal(samples);
  const start = (from * total) / 100;
  const end = (to * total) / 100;
  let seen = 0;

  return samples
    .map(({ value, count }) => {
      const before = seen;

      seen += count;

      return { value, count: Math.min(seen, end) - Math.max(before, start) };
    })
    .filter(({ count }) => count > 0);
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
