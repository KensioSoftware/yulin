import type { SimCloudWatchDatapoint } from "./sim-cloudwatch-datapoint.js";
import type { SimCloudWatchDimension } from "./sim-cloudwatch-dimension.js";
import {
  type SimCloudWatchGauge,
  type SimCloudWatchGaugeRange,
  simCloudWatchSingleValue,
} from "./sim-cloudwatch-gauge.js";
import type { SimCloudWatchUnit } from "./sim-cloudwatch-unit.js";

/**
 * What names one metric apart from every other.
 *
 * All three parts matter. Real CloudWatch treats a metric with one dimension
 * and the same metric with two as different metrics entirely, and rolls nothing
 * up between them.
 */
export interface SimCloudWatchMetricIdentity {
  readonly namespace: string;
  readonly metricName: string;
  readonly dimensions: readonly SimCloudWatchDimension[];
}

/**
 * Which observations of a metric a request is asking about.
 */
export interface SimCloudWatchDatapointWindow {
  /** The first instant included, in milliseconds since the epoch. */
  readonly startTime: number;

  /** The first instant excluded, as real CloudWatch reads an end time. */
  readonly endTime: number;

  /** Keep only observations recorded in this unit, if one is named. */
  readonly unit?: SimCloudWatchUnit | undefined;
}

interface SimCloudWatchMetricGauge {
  readonly gauge: SimCloudWatchGauge;
  readonly unit: SimCloudWatchUnit | undefined;
}

/**
 * One metric in a simulated CloudWatch scope, and everything written to it.
 */
export class SimCloudWatchMetric {
  readonly namespace: string;
  readonly metricName: string;
  readonly dimensions: readonly SimCloudWatchDimension[];

  readonly #datapoints: SimCloudWatchDatapoint[] = [];
  readonly #gauges: SimCloudWatchMetricGauge[] = [];

  constructor(identity: SimCloudWatchMetricIdentity) {
    this.namespace = identity.namespace;
    this.metricName = identity.metricName;
    this.dimensions = identity.dimensions;
  }

  /**
   * Every observation of this metric, in the order it was written, followed by
   * whatever its gauges have sampled.
   */
  get datapoints(): readonly SimCloudWatchDatapoint[] {
    return [
      ...this.#datapoints,
      ...this.#sampled({ startTime: -Infinity, endTime: Infinity }),
    ];
  }

  /**
   * When this metric was last written to, if it ever was.
   */
  get lastWrittenAt(): number | undefined {
    let latest: number | undefined;

    for (const { timestamp } of this.#datapoints) {
      latest = Math.max(latest ?? timestamp, timestamp);
    }

    for (const { gauge } of this.#gauges) {
      const sampledAt = gauge.lastSampledAt();

      if (sampledAt !== undefined) {
        latest = Math.max(latest ?? sampledAt, sampledAt);
      }
    }

    return latest;
  }

  /**
   * Record one observation.
   */
  record(datapoint: SimCloudWatchDatapoint): void {
    this.#datapoints.push(datapoint);
  }

  /**
   * Read a gauge alongside the observations recorded here.
   *
   * A metric can have several. A queue deleted and created again under the
   * same name has one from each queue.
   */
  observe(
    gauge: SimCloudWatchGauge,
    unit: SimCloudWatchUnit | undefined,
  ): void {
    this.#gauges.push({ gauge, unit });
  }

  /**
   * The observations falling in a window, earliest first.
   */
  within(
    window: SimCloudWatchDatapointWindow,
  ): readonly SimCloudWatchDatapoint[] {
    return [...this.#datapoints, ...this.#sampled(window)]
      .filter(
        (datapoint) =>
          datapoint.timestamp >= window.startTime &&
          datapoint.timestamp < window.endTime &&
          (window.unit === undefined || datapoint.unit === window.unit),
      )
      .toSorted((left, right) => left.timestamp - right.timestamp);
  }

  #sampled(range: SimCloudWatchGaugeRange): readonly SimCloudWatchDatapoint[] {
    return this.#gauges.flatMap(({ gauge, unit }) =>
      gauge
        .samplesWithin(range)
        .map(({ timestamp, value }) =>
          simCloudWatchSingleValue(timestamp, value, unit),
        ),
    );
  }
}
