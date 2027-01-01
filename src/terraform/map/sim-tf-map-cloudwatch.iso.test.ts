import { describe, it } from "vitest";
import {
  assertArrayEquals,
  assertIdentical,
  assertObjectEquals,
  assertObjectMatches,
  assertUndefined,
} from "@kensio/smartass";
import { terraformPlanResourceFactory } from "../../../test/terraform/plan/terraform-plan.factory.js";
import { terraformMappingContext as contextFor } from "../../../test/terraform/plan/terraform-mapping-context.js";
import { compositeAlarm, metricAlarm } from "./sim-tf-map-cloudwatch.js";

/** An alarm watching a queue, with everything CloudWatch requires stated. */
function alarmValues(values: Record<string, unknown>): Record<string, unknown> {
  return {
    alarm_name: "orders-dlq-depth",
    namespace: "AWS/SQS",
    metric_name: "ApproximateNumberOfMessagesVisible",
    statistic: "Maximum",
    period: 300,
    evaluation_periods: 1,
    threshold: 0,
    comparison_operator: "GreaterThanThreshold",
    ...values,
  };
}

/** A metric block with everything CloudWatch requires stated. */
const failed = {
  namespace: "Orders",
  metric_name: "Failed",
  period: 60,
  stat: "Sum",
};

describe("mapping a CloudWatch metric alarm", () => {
  it("rebuilds the dimensions as the list CloudFormation holds", () => {
    // Given an alarm whose dimensions Terraform states as a map
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "dlq_depth",
          values: alarmValues({
            dimensions: { QueueName: "orders-processing-dlq" },
          }),
        }),
      ],
    });

    // When it is mapped
    // Then each entry is a name and value pair
    assertObjectEquals(metricAlarm(context).Properties["Dimensions"], [
      { Name: "QueueName", Value: "orders-processing-dlq" },
    ]);
  });

  it("drops a dimension whose value the plan could not resolve", () => {
    // Given an alarm one of whose dimension values stayed unknown. The
    // references survive for the map rather than per key, so which dimension a
    // resolved value belongs to is not in the plan
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "dlq_depth",
          values: alarmValues({
            dimensions: { QueueName: undefined, Stage: "test" },
          }),
        }),
      ],
    });
    const mapped = metricAlarm(context);

    // When it is mapped
    // Then the dimension with no value is left out, since PutMetricAlarm
    // refuses one, and the map is recorded
    assertObjectEquals(mapped.Properties["Dimensions"], [
      { Name: "Stage", Value: "test" },
    ]);
    assertArrayEquals(mapped.lost ?? [], ["dimensions"]);
  });

  it("resolves the topic an alarm notifies into a list of one", () => {
    // Given an alarm whose actions name a topic of the same plan, so the
    // whole list arrives unknown
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "dlq_depth",
          values: alarmValues({}),
          unknown: { alarm_actions: true },
          references: {
            alarm_actions: ["aws_sns_topic.alerts.arn", "aws_sns_topic.alerts"],
          },
        }),
        terraformPlanResourceFactory.make({
          type: "aws_sns_topic",
          name: "alerts",
          values: { name: "orders-alerts" },
        }),
      ],
    });

    // When it is mapped
    // Then the actions are a list holding what the reference resolves to.
    // Terraform lists the attribute form and the bare resource form of one
    // reference, and both give the same topic ARN, so the alarm notifies one
    // topic rather than the same topic twice
    assertObjectEquals(metricAlarm(context).Properties["AlarmActions"], [
      { Ref: "AwsSnsTopicAlerts" },
    ]);
  });

  it("requires what PutMetricAlarm requires", () => {
    // Given an alarm with no metric to watch
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "nothing",
          values: {
            alarm_name: "orders-watching-nothing",
            evaluation_periods: 1,
            threshold: 1,
            comparison_operator: "GreaterThanThreshold",
          },
        }),
      ],
    });
    const mapped = metricAlarm(context);

    // When it is mapped
    // Then the properties it could not fill are named, so settling leaves the
    // alarm out rather than failing the Stack around it
    assertUndefined(mapped.Properties["Namespace"]);
    assertArrayEquals(mapped.requires ?? [], [
      "Namespace",
      "MetricName",
      "Statistic",
      "Period",
      "EvaluationPeriods",
      "Threshold",
      "ComparisonOperator",
    ]);
  });

  it("carries a percentile in place of a statistic", () => {
    // Given an alarm on p99
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "slow",
          values: alarmValues({
            statistic: undefined,
            extended_statistic: "p99",
            evaluate_low_sample_count_percentiles: "ignore",
          }),
        }),
      ],
    });
    const mapped = metricAlarm(context);

    // When it is mapped
    // Then the percentile goes across, and is what the alarm needs
    assertObjectMatches(mapped.Properties, {
      ExtendedStatistic: "p99",
      EvaluateLowSampleCountPercentile: "ignore",
    });
    assertArrayEquals(mapped.requires?.slice(0, 4) ?? [], [
      "Namespace",
      "MetricName",
      "ExtendedStatistic",
      "Period",
    ]);
  });

  it("builds Metrics out of metric_query blocks", () => {
    // Given an alarm on an expression, with the empty strings the provider
    // fills in, and one dimension the plan could not resolve
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "error_rate",
          values: {
            evaluation_periods: 1,
            threshold: 5,
            comparison_operator: "GreaterThanThreshold",
            metric_query: [
              {
                account_id: "",
                id: "rate",
                expression: "failed / 60",
                label: "Rate",
                metric: [],
                return_data: true,
              },
              {
                account_id: "",
                id: "failed",
                expression: "",
                label: "",
                metric: [
                  {
                    namespace: "Orders",
                    metric_name: "Failed",
                    period: 60,
                    stat: "Sum",
                    unit: "",
                    dimensions: { Channel: "web", Function: undefined },
                  },
                ],
              },
            ],
          },
        }),
      ],
    });
    const mapped = metricAlarm(context);

    // When it is mapped
    // Then each block is a query, no single metric is asked for, and the
    // dimension is recorded
    assertObjectEquals(mapped.Properties["Metrics"], [
      {
        Id: "rate",
        Expression: "failed / 60",
        Label: "Rate",
        ReturnData: true,
      },
      {
        Id: "failed",
        MetricStat: {
          Period: 60,
          Stat: "Sum",
          Metric: {
            Namespace: "Orders",
            MetricName: "Failed",
            Dimensions: [{ Name: "Channel", Value: "web" }],
          },
        },
      },
    ]);
    assertArrayEquals(mapped.requires ?? [], [
      "Metrics",
      "EvaluationPeriods",
      "Threshold",
      "ComparisonOperator",
    ]);
    assertArrayEquals(mapped.lost ?? [], ["metric_query"]);
  });

  it.each([
    ["a metric with no name", { metric: [{ ...failed, metric_name: null }] }],
    ["a metric with no statistic", { metric: [{ ...failed, stat: null }] }],
    ["neither a metric nor an expression", { metric: [] }],
  ])("is refused with a query holding %s", (_case, query) => {
    // Given an alarm one of whose queries the plan could not fully resolve
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_metric_alarm",
          name: "error_rate",
          values: {
            evaluation_periods: 1,
            threshold: 5,
            comparison_operator: "GreaterThanThreshold",
            metric_query: [
              { id: "rate", expression: "failed / 60", return_data: true },
              { id: "failed", ...query },
            ],
          },
        }),
      ],
    });
    const mapped = metricAlarm(context);

    // When it is mapped
    // Then it has no Metrics and needs them, so the import leaves it out
    assertUndefined(mapped.Properties["Metrics"]);
    assertIdentical(mapped.requires?.[0], "Metrics");
  });
});

describe("mapping a CloudWatch composite alarm", () => {
  it("carries its rule, and records a suppressor", () => {
    // Given a composite alarm another alarm suppresses
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_composite_alarm",
          name: "checkout",
          values: {
            alarm_name: "Checkout",
            alarm_rule: "ALARM(OrdersFailing)",
            actions_suppressor: [{ alarm: "Maintenance" }],
          },
        }),
      ],
    });
    const mapped = compositeAlarm(context);

    // When it is mapped
    // Then the rule goes across and the suppressor does not
    assertIdentical(mapped.Type, "AWS::CloudWatch::CompositeAlarm");
    assertObjectEquals(mapped.Properties, {
      AlarmName: "Checkout",
      AlarmRule: "ALARM(OrdersFailing)",
    });
    assertArrayEquals(mapped.lost ?? [], ["actions_suppressor"]);
  });
});
