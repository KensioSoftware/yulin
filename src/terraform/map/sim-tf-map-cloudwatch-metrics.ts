import type { SimCfnTemplateValue } from "../../service/cloudformation/template/value/sim-cfn-template-value.js";
import { isRecord } from "../../util/type-guard/record.js";
import {
  blocks,
  field,
  properties,
  type TerraformMappingContext,
} from "../sim-tf-attributes.js";
import { blockFields } from "../sim-tf-nested-attributes.js";
import { readDimensions } from "./sim-tf-map-cloudwatch-dimensions.js";

/** An alarm's metric queries, and what they could not carry across. */
interface AlarmMetrics {
  readonly value: SimCfnTemplateValue | undefined;
  readonly lost: readonly string[];

  /** Whether the alarm has queries at all, readable or not. */
  readonly isStated: boolean;
}

/**
 * The `Metrics` a metric math alarm watches, from its `metric_query` blocks.
 *
 * A dimension the plan could not resolve is dropped, as one on the alarm
 * itself is, and the blocks are recorded. A query missing something
 * PutMetricAlarm requires leaves the alarm with no `Metrics`, because an
 * expression may be reading it.
 */
export function alarmMetrics(context: TerraformMappingContext): AlarmMetrics {
  const queries = blocks(context, "metric_query").map((query) =>
    metricQuery(query),
  );

  const isStated = queries.length > 0;

  return {
    isStated,
    value:
      isStated && queries.every((query) => query.isComplete)
        ? queries.map((query) => query.value)
        : undefined,
    lost: queries.some((query) => query.lost) ? ["metric_query"] : [],
  };
}

function metricQuery(query: Record<string, unknown>): {
  readonly value: Record<string, SimCfnTemplateValue>;
  readonly lost: boolean;
  readonly isComplete: boolean;
} {
  const metrics = field(query, "metric");
  const metric: unknown = Array.isArray(metrics) ? metrics.at(0) : undefined;
  const fields = blockFields(withoutEmpty(query), {
    Id: "id",
    Expression: "expression",
    Label: "label",
    Period: "period",
    ReturnData: "return_data",
    AccountId: "account_id",
  });

  if (!isRecord(metric)) {
    return {
      value: fields,
      lost: false,
      isComplete: has(fields, "Id", "Expression"),
    };
  }

  const dimensions = readDimensions(field(metric, "dimensions"));
  const read = blockFields(withoutEmpty(metric), {
    Period: "period",
    Stat: "stat",
    Unit: "unit",
  });
  const named = blockFields(withoutEmpty(metric), {
    Namespace: "namespace",
    MetricName: "metric_name",
  });

  return {
    value: {
      ...fields,
      MetricStat: {
        ...read,
        Metric: {
          ...named,
          ...properties({ Dimensions: dimensions.value }),
        },
      },
    },
    lost: dimensions.lost.length > 0,
    isComplete:
      has(fields, "Id") &&
      has(read, "Period", "Stat") &&
      has(named, "Namespace", "MetricName"),
  };
}

function has(
  record: Readonly<Record<string, SimCfnTemplateValue>>,
  ...names: readonly string[]
): boolean {
  // oxlint-disable-next-line security/detect-object-injection
  return names.every((name) => record[name] !== undefined);
}

/** A block without the strings the provider writes empty for a field unset. */
function withoutEmpty(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== ""),
  );
}
