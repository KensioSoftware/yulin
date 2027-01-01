import {
  blocks,
  properties,
  renamed,
  tags,
  type TerraformMappingContext,
} from "../sim-tf-attributes.js";
import { attributeList } from "../sim-tf-nested-attributes.js";
import { alarmDimensions } from "./sim-tf-map-cloudwatch-dimensions.js";
import { alarmMetrics } from "./sim-tf-map-cloudwatch-metrics.js";
import type { SimCfnTemplateValue } from "../../service/cloudformation/template/value/sim-cfn-template-value.js";
import type { TerraformMappedResource } from "../sim-tf-mapping.type.js";

/** The properties every alarm is refused without. */
const required = ["EvaluationPeriods", "Threshold", "ComparisonOperator"];

/**
 * The properties an alarm needs to have something to watch.
 *
 * `metric_query` blocks stand in for the other four. An `extended_statistic`
 * stands in for the `statistic`.
 */
function requiredToWatch(
  watched: Readonly<Record<string, SimCfnTemplateValue>>,
  hasQueries: boolean,
): readonly string[] {
  if (hasQueries) {
    return ["Metrics"];
  }

  return [
    "Namespace",
    "MetricName",
    watched["ExtendedStatistic"] === undefined
      ? "Statistic"
      : "ExtendedStatistic",
    "Period",
  ];
}

/** The attributes both alarm resources share. */
function commonProperties(
  context: TerraformMappingContext,
): Record<string, SimCfnTemplateValue> {
  return {
    ...renamed(context, {
      AlarmName: "alarm_name",
      AlarmDescription: "alarm_description",
      ActionsEnabled: "actions_enabled",
    }),
    ...properties({
      AlarmActions: attributeList(context, "alarm_actions"),
      OKActions: attributeList(context, "ok_actions"),
      InsufficientDataActions: attributeList(
        context,
        "insufficient_data_actions",
      ),
      Tags: tags(context),
    }),
  };
}

/**
 * A metric alarm, on one metric or on the queries of its `metric_query`
 * blocks.
 */
export function metricAlarm(
  context: TerraformMappingContext,
): TerraformMappedResource {
  const identified = alarmDimensions(context);
  const queries = alarmMetrics(context);
  const watched = {
    ...renamed(context, {
      Namespace: "namespace",
      MetricName: "metric_name",
      Statistic: "statistic",
      ExtendedStatistic: "extended_statistic",
      EvaluateLowSampleCountPercentile: "evaluate_low_sample_count_percentiles",
      Unit: "unit",
      Period: "period",
    }),
    ...properties({ Dimensions: identified.value, Metrics: queries.value }),
  };

  return {
    Type: "AWS::CloudWatch::Alarm",
    Properties: {
      ...commonProperties(context),
      ...watched,
      ...renamed(context, {
        EvaluationPeriods: "evaluation_periods",
        DatapointsToAlarm: "datapoints_to_alarm",
        Threshold: "threshold",
        ComparisonOperator: "comparison_operator",
        TreatMissingData: "treat_missing_data",
      }),
    },
    requires: [...requiredToWatch(watched, queries.isStated), ...required],
    lost: [...identified.lost, ...queries.lost],
  };
}

/**
 * A composite alarm.
 *
 * Its rule names other alarms. The names Terraform was given are in the plan,
 * and `DependsOn` puts the alarms they name before this one.
 */
export function compositeAlarm(
  context: TerraformMappingContext,
): TerraformMappedResource {
  return {
    Type: "AWS::CloudWatch::CompositeAlarm",
    Properties: {
      ...commonProperties(context),
      ...renamed(context, { AlarmRule: "alarm_rule" }),
    },
    requires: ["AlarmRule"],
    lost: ["actions_suppressor"].filter(
      (name) => blocks(context, name).length > 0,
    ),
  };
}
