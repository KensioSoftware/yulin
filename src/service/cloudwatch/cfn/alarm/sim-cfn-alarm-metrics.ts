import type {
  SimCloudWatchMetricDataQueryInput,
  SimCloudWatchMetricStatInput,
} from "../../command/query/query.command.js";
import type { SimCfnAlarmValues } from "./sim-cfn-alarm-values.js";

const queryKeys = new Set([
  "AccountId",
  "Expression",
  "Id",
  "Label",
  "MetricStat",
  "Period",
  "ReturnData",
]);
const metricStatKeys = new Set(["Metric", "Period", "Stat", "Unit"]);
const metricKeys = new Set(["Dimensions", "MetricName", "Namespace"]);

/**
 * The `Metrics` of an AWS::CloudWatch::Alarm, which is what a CDK
 * `MathExpression` alarm synthesizes to.
 */
export function simCfnAlarmMetrics(
  values: SimCfnAlarmValues,
): readonly SimCloudWatchMetricDataQueryInput[] | undefined {
  return values.nestedList("Metrics")?.map((query) => {
    query.onlyHas(queryKeys, "MetricDataQuery");

    return {
      Id: query.string("Id"),
      Expression: query.string("Expression"),
      Label: query.string("Label"),
      Period: query.number("Period"),
      ReturnData: query.boolean("ReturnData"),
      AccountId: query.string("AccountId"),
      MetricStat: metricStat(query.nested("MetricStat")),
    };
  });
}

function metricStat(
  values: SimCfnAlarmValues | undefined,
): SimCloudWatchMetricStatInput | undefined {
  if (values === undefined) {
    return undefined;
  }

  const metric = values
    .onlyHas(metricStatKeys, "MetricStat")
    .nested("Metric")
    ?.onlyHas(metricKeys, "Metric");

  return {
    Metric: {
      Namespace: metric?.string("Namespace"),
      MetricName: metric?.string("MetricName"),
      Dimensions: metric?.dimensions(),
    },
    Period: values.number("Period"),
    Stat: values.string("Stat"),
    Unit: values.string("Unit"),
  };
}
