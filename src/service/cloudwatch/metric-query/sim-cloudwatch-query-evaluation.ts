import { SimCloudWatchInvalidParameterValueException } from "../error/sim-cloudwatch.error.js";
import type { SimCloudWatchMetricStore } from "../metric/sim-cloudwatch-metric-store.js";
import {
  simCloudWatchPeriodAggregates,
  simCloudWatchPeriodStart,
} from "../metric/sim-cloudwatch-period.js";
import type { SimCloudWatchTimeRange } from "../metric/sim-cloudwatch-time-range.js";
import { evaluateSimCloudWatchMath } from "./math/sim-cloudwatch-math-evaluator.js";
import type { SimCloudWatchMathValue } from "./math/sim-cloudwatch-math-value.js";
import { simCloudWatchExpressionPeriod } from "./sim-cloudwatch-expression-period.js";
import type {
  SimCloudWatchExpressionQuery,
  SimCloudWatchMetricQuery,
  SimCloudWatchMetricStatQuery,
} from "./sim-cloudwatch-metric-query.js";
import {
  type SimCloudWatchGrid,
  type SimCloudWatchSeries,
  simCloudWatchSeries,
} from "./sim-cloudwatch-series.js";

const millisecondsPerSecond = 1000;

interface SimCloudWatchQueryEvaluationProperties {
  readonly metrics: SimCloudWatchMetricStore;
  readonly queries: readonly SimCloudWatchMetricQuery[];
  readonly range: SimCloudWatchTimeRange;

  /** The instant periods are measured from, which is the epoch by default. */
  readonly measuredFrom?: number | undefined;
}

/**
 * Answers a set of queries that may refer to each other, over one window.
 */
export class SimCloudWatchQueryEvaluation {
  readonly #metrics: SimCloudWatchMetricStore;
  readonly #queries: ReadonlyMap<string, SimCloudWatchMetricQuery>;
  readonly #range: SimCloudWatchTimeRange;
  readonly #measuredFrom: number;
  readonly #values = new Map<string, SimCloudWatchMathValue>();
  readonly #metricSeriesById = new Map<string, SimCloudWatchSeries>();
  readonly #evaluating = new Set<string>();

  constructor(properties: SimCloudWatchQueryEvaluationProperties) {
    this.#metrics = properties.metrics;
    this.#queries = new Map(
      properties.queries.map((query) => [query.id, query]),
    );
    this.#range = properties.range;
    this.#measuredFrom = properties.measuredFrom ?? 0;
  }

  /**
   * The time series one query answers with.
   *
   * A metric answers with one. An expression over an array of time series can
   * answer with several.
   */
  series(query: SimCloudWatchMetricQuery): readonly SimCloudWatchSeries[] {
    const value = this.#valueOf(query);

    if (value.kind === "scalar") {
      throw new SimCloudWatchInvalidParameterValueException(
        `The expression ${query.id} comes to a single number, and an ` +
          `expression must come to a time series.`,
      );
    }

    return value.kind === "series" ? [value.series] : value.array;
  }

  #valueOf(query: SimCloudWatchMetricQuery): SimCloudWatchMathValue {
    const known = this.#values.get(query.id);

    if (known !== undefined) {
      return known;
    }

    if (this.#evaluating.has(query.id)) {
      throw new SimCloudWatchInvalidParameterValueException(
        `The expression ${query.id} depends on itself.`,
      );
    }

    this.#evaluating.add(query.id);

    const value =
      query.kind === "metricStat"
        ? ({ kind: "series", series: this.#metricSeries(query) } as const)
        : this.#expressionValue(query);

    this.#evaluating.delete(query.id);
    this.#values.set(query.id, value);

    return value;
  }

  #metricSeries(query: SimCloudWatchMetricStatQuery): SimCloudWatchSeries {
    const known = this.#metricSeriesById.get(query.id);

    if (known !== undefined) {
      return known;
    }

    const series = this.#readMetric(query);

    this.#metricSeriesById.set(query.id, series);

    return series;
  }

  #readMetric(query: SimCloudWatchMetricStatQuery): SimCloudWatchSeries {
    const datapoints =
      this.#metrics
        .find(query.metric)
        ?.within({ ...this.#range, unit: query.unit }) ?? [];

    return simCloudWatchSeries(
      query.label ?? query.metric.metricName,
      simCloudWatchPeriodAggregates(
        datapoints,
        query.period,
        this.#measuredFrom,
      )
        .entries()
        .map(([start, aggregate]) => [start, query.stat.read(aggregate)]),
    );
  }

  #expressionValue(
    query: SimCloudWatchExpressionQuery,
  ): SimCloudWatchMathValue {
    const label = query.label ?? query.id;
    const queries = this.#queries.values().toArray();
    const value = evaluateSimCloudWatchMath(query.math, {
      label,
      grid: this.#grid(simCloudWatchExpressionPeriod(query, queries)),
      named: (id) => this.#named(id),
      metrics: () =>
        queries
          .filter((one) => one.kind === "metricStat")
          .map((metric) => ({
            id: metric.id,
            period: metric.period,
            series: this.#metricSeries(metric),
          })),
    });

    return value.kind === "series"
      ? { kind: "series", series: { ...value.series, label } }
      : value;
  }

  #named(id: string): SimCloudWatchMathValue {
    const query = this.#queries.get(id);

    if (query === undefined) {
      throw new SimCloudWatchInvalidParameterValueException(
        `The expression names ${id}, and no query in the request has that Id.`,
      );
    }

    return this.#valueOf(query);
  }

  /** The start of every period the window touches. */
  #grid(period: number): SimCloudWatchGrid {
    const { startTime, endTime } = this.#range;
    const first = simCloudWatchPeriodStart(
      startTime,
      period,
      this.#measuredFrom,
    );
    const milliseconds = period * millisecondsPerSecond;

    return Array.from(
      { length: Math.ceil((endTime - first) / milliseconds) },
      (_, index) => first + index * milliseconds,
    );
  }
}
