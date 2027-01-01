import type { SimCloudWatchMetricStore } from "../metric/sim-cloudwatch-metric-store.js";
import type { SimCloudWatchAlarmDefinition } from "./sim-cloudwatch-alarm-definition.js";

const millisecondsPerSecond = 1000;
const percentilePattern = /^p([\d.]+)$/;

/**
 * Whether an alarm leaves its state alone because too few values have been
 * measured for its percentile to mean much.
 *
 * Only `EvaluateLowSampleCountPercentile: ignore` asks for this. A percentile
 * from p50 up needs 10/(1-percentile) values, and one below needs
 * 10/percentile. The rule covers neither p0 nor p100, and an alarm on an
 * expression watches no percentile of its own, and those always evaluate.
 *
 * AWS says the state is kept during periods with too few values, and leaves a
 * mixture of periods out. Here every evaluated period needs enough.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/percentiles-with-low-samples.html
 */
export function hasTooFewSimCloudWatchSamples(
  metrics: SimCloudWatchMetricStore,
  definition: SimCloudWatchAlarmDefinition,
  now: Date,
): boolean {
  const { watches, period, evaluationPeriods } = definition;

  const query = watches.kind === "metric" ? watches.query : watches.returned;

  if (query.kind !== "metricStat" || watches.lowSamples !== "ignore") {
    return false;
  }

  const [, percentage] = percentilePattern.exec(query.stat.name) ?? [];

  if (percentage === undefined) {
    return false;
  }

  const needed = samplesNeeded(Number(percentage));
  const metric = metrics.find(query.metric);
  const milliseconds = period * millisecondsPerSecond;

  return Array.from({ length: evaluationPeriods }).some((_, index) => {
    const endTime = now.getTime() - index * milliseconds;
    const measured = metric
      ?.within({ startTime: endTime - milliseconds, endTime, unit: query.unit })
      .reduce((total, datapoint) => total + datapoint.sampleCount, 0);

    return (measured ?? 0) < needed;
  });
}

/**
 * How many values a percentile needs, which is none for p0 and p100.
 *
 * 100 - 99.9 is slightly off in floating point, and rounding takes that out.
 */
function samplesNeeded(percentage: number): number {
  const tail = percentage >= 50 ? 100 - percentage : percentage;

  return tail === 0 ? 0 : Number((1000 / tail).toFixed(6));
}
