import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import type { SimLogsPatternMatch } from "../event/pattern/sim-logs-structured-pattern.js";
import type { SimLogsFilterPattern } from "../event/sim-logs-filter-pattern.js";
import type {
  SimLogsMetricDatapoint,
  SimLogsMetricDimension,
} from "./sim-logs-metric-datapoint.js";
import { refuseUnreadableDimensions } from "./sim-logs-metric-field-dimensions.js";
import {
  isSimLogsFieldReference,
  refuseUnreadableMetricValue,
  simLogsMetricNumber,
} from "./sim-logs-metric-field-reference.js";

export interface SimLogsMetricTransformationProperties {
  readonly metricNamespace: string;
  readonly metricName: string;
  readonly metricValue: string;
  readonly defaultValue: number | undefined;
  readonly unit: string | undefined;
  readonly dimensions: readonly SimLogsMetricDimension[];
}

/**
 * How one metric filter turns a log event into a metric datapoint.
 *
 * The value is either a literal number or a reference to a field of the
 * matched event, such as `$.latency`. A dimension's value is always a
 * reference.
 */
export class SimLogsMetricTransformation {
  readonly metricNamespace: string;
  readonly metricName: string;
  readonly metricValue: string;
  readonly defaultValue: number | undefined;
  readonly unit: string | undefined;
  readonly dimensions: readonly SimLogsMetricDimension[];

  constructor(properties: SimLogsMetricTransformationProperties) {
    this.metricNamespace = properties.metricNamespace;
    this.metricName = properties.metricName;
    this.metricValue = properties.metricValue;
    this.defaultValue = properties.defaultValue;
    this.unit = properties.unit;
    this.dimensions = properties.dimensions;

    refuseUnreadableMetricValue(properties.metricValue);
    refuseDefaultValueWithDimensions(properties);
  }

  /**
   * Refuse a filter pattern that cannot give this transformation the fields it
   * reads.
   */
  checkPattern(pattern: SimLogsFilterPattern): void {
    if (isSimLogsFieldReference(this.metricValue)) {
      pattern.checkReference(this.metricValue);
    }

    refuseUnreadableDimensions(this.dimensions, pattern);
  }

  /**
   * The datapoint one matching log event publishes.
   *
   * There is none where the value is read from a field the event has no number
   * in. A dimension whose field the event lacks is left off the datapoint.
   */
  matched(
    match: SimLogsPatternMatch,
    timestamp: number,
  ): SimLogsMetricDatapoint | undefined {
    const value = this.matchedValue(match);

    if (value === undefined) {
      return undefined;
    }

    const dimensions = this.dimensions.flatMap(({ name, value: reference }) => {
      const read = match.read(reference);

      if (read === undefined || read === "") {
        return [];
      }

      return { name, value: read };
    });

    return this.datapoint(value, timestamp, dimensions);
  }

  /**
   * The datapoint one period that matched nothing publishes, where the
   * transformation sets a default value.
   *
   * A transformation with no default value publishes nothing for a period it
   * matched nothing in, which is what leaves the metric with no datapoint at
   * all over a quiet stretch.
   */
  unmatched(timestamp: number): SimLogsMetricDatapoint | undefined {
    return this.defaultValue === undefined
      ? undefined
      : this.datapoint(this.defaultValue, timestamp, []);
  }

  private matchedValue(match: SimLogsPatternMatch): number | undefined {
    if (!isSimLogsFieldReference(this.metricValue)) {
      return Number(this.metricValue);
    }

    return simLogsMetricNumber(match.read(this.metricValue));
  }

  private datapoint(
    value: number,
    timestamp: number,
    dimensions: readonly SimLogsMetricDimension[],
  ): SimLogsMetricDatapoint {
    return {
      namespace: this.metricNamespace,
      metricName: this.metricName,
      value,
      timestamp,
      unit: this.unit,
      dimensions,
    };
  }
}

/**
 * Refuse a default value on a transformation that also has dimensions.
 *
 * Real CloudWatch Logs allows one or the other. A metric a filter gives
 * dimensions to cannot have a default value, because the default would have to
 * be reported against every dimension value the filter has ever seen.
 */
function refuseDefaultValueWithDimensions(
  properties: SimLogsMetricTransformationProperties,
): void {
  if (
    properties.defaultValue !== undefined &&
    properties.dimensions.length > 0
  ) {
    throw new SimLogsInvalidParameterException(
      "A metric filter transformation carrying dimensions cannot also carry " +
        "a defaultValue. CloudWatch Logs allows one or the other.",
    );
  }
}
