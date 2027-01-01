import type { SimCloudWatchMetricStore } from "../metric/sim-cloudwatch-metric-store.js";
import { SimCloudWatchQueryEvaluation } from "../metric-query/sim-cloudwatch-query-evaluation.js";
import type { SimCloudWatchAlarmDefinition } from "./sim-cloudwatch-alarm-definition.js";

const millisecondsPerSecond = 1000;
const secondsPerMinute = 60;
const secondsPerHour = 3600;
const secondsPerDay = 86_400;

/**
 * How many periods an alarm reads beyond the ones it decides on.
 *
 * Real CloudWatch reads more than `EvaluationPeriods` so that a late or missing
 * datapoint has an older one to stand in for it. AWS documents the number only
 * by example, where three evaluation periods read five.
 */
const extraPeriods = 2;

/**
 * One period an alarm read, and what the metric came to in it.
 */
export interface SimCloudWatchAlarmPeriod {
  readonly start: Date;

  /** Undefined where nothing was published into the period. */
  readonly value: number | undefined;
}

/**
 * How often an alarm evaluates, in seconds.
 *
 * It evaluates every minute whatever its period is, and every hour once it
 * looks back over more than a day.
 */
function evaluationInterval(definition: SimCloudWatchAlarmDefinition): number {
  return definition.period * definition.evaluationPeriods > secondsPerDay
    ? secondsPerHour
    : secondsPerMinute;
}

/**
 * The next instant an alarm evaluates at.
 */
export function simCloudWatchNextEvaluation(
  now: Date,
  definition: SimCloudWatchAlarmDefinition,
): Date {
  const interval = evaluationInterval(definition) * millisecondsPerSecond;

  return new Date((Math.floor(now.getTime() / interval) + 1) * interval);
}

/**
 * Read the periods an alarm evaluates at an instant, oldest first.
 *
 * The periods end at that instant and slide with it. A five-minute alarm
 * evaluating at 09:03 reads 08:58 to 09:03 as its latest period, and 08:59 to
 * 09:04 a minute later.
 */
export function simCloudWatchAlarmPeriods(
  metrics: SimCloudWatchMetricStore,
  definition: SimCloudWatchAlarmDefinition,
  now: Date,
): readonly SimCloudWatchAlarmPeriod[] {
  const { watches } = definition;
  const count = definition.evaluationPeriods + extraPeriods;
  const milliseconds = definition.period * millisecondsPerSecond;
  const endTime = now.getTime();
  const startTime = endTime - count * milliseconds;
  const single = watches.kind === "metric";
  const [series] = new SimCloudWatchQueryEvaluation({
    metrics,
    queries: single ? [watches.query] : watches.queries,
    range: { startTime, endTime },
    measuredFrom: endTime,
  }).series(single ? watches.query : watches.returned);

  return Array.from({ length: count }, (_, index) => {
    const start = startTime + index * milliseconds;

    return { start: new Date(start), value: series?.values.get(start) };
  });
}
