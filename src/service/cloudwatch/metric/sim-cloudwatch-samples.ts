import type { SimCloudWatchDatapoint } from "./sim-cloudwatch-datapoint.js";

/**
 * One measured value, and how many times it was measured.
 */
export interface SimCloudWatchSample {
  readonly value: number;
  readonly count: number;
}

/**
 * The individual values behind some datapoints, smallest first, or undefined
 * when they cannot be known.
 *
 * A datapoint whose minimum and maximum agree measured one value throughout,
 * which covers a plain `Value` and the statistic sets CloudWatch can still read
 * a percentile from. Any other statistic set hides its values, and one of those
 * in a period makes the values of the whole period unknown. CloudWatch also
 * reports no percentile where any value is negative.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Statistics-definitions.html
 */
export function simCloudWatchSamples(
  datapoints: readonly SimCloudWatchDatapoint[],
): readonly SimCloudWatchSample[] | undefined {
  const samples: SimCloudWatchSample[] = [];

  for (const datapoint of datapoints) {
    const measured = samplesOf(datapoint);

    if (measured === undefined || datapoint.minimum < 0) {
      return undefined;
    }

    samples.push(...measured);
  }

  return samples.toSorted((left, right) => left.value - right.value);
}

function samplesOf(
  datapoint: SimCloudWatchDatapoint,
): readonly SimCloudWatchSample[] | undefined {
  if (datapoint.samples !== undefined) {
    return datapoint.samples;
  }

  const { minimum, maximum, sum, sampleCount } = datapoint;

  return minimum === maximum && sum === minimum * sampleCount
    ? [{ value: minimum, count: sampleCount }]
    : undefined;
}
