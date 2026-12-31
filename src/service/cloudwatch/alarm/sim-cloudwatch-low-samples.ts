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
 * 10/percentile.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/percentiles-with-low-samples.html
 */
export function hasTooFewSimCloudWatchSamples(
  metrics: SimCloudWatchMetricStore,
  definition: SimCloudWatchAlarmDefinition,
  now: Date,
): boolean {
  const { watches, period, evaluationPeriods } = definition;

  if (watches.kind !== "metric" || watches.lowSamples !== "ignore") {
    return false;
  }

  const [, percentage] = percentilePattern.exec(watches.query.stat.name) ?? [];

  if (percentage === undefined) {
    return false;
  }

  const endTime = now.getTime();
  const span = period * evaluationPeriods * millisecondsPerSecond;
  const measured = metrics
    .find(watches.query.metric)
    ?.within({ startTime: endTime - span, endTime, unit: watches.query.unit })
    .reduce((total, datapoint) => total + datapoint.sampleCount, 0);

  return (measured ?? 0) < samplesNeeded(Number(percentage));
}

function samplesNeeded(percentage: number): number {
  return 1000 / (percentage >= 50 ? 100 - percentage : percentage);
}
