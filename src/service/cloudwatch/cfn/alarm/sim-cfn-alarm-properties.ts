import { SimCfnGeneratedResourceName } from "../../../cloudformation/resource/name/sim-cfn-generated-resource-name.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type {
  SimPutCompositeAlarmCommandInput,
  SimPutMetricAlarmCommandInput,
} from "../../command/alarm/alarm.command.js";
import { simCloudWatchMaximumNameLength } from "../../metric/sim-cloudwatch-name.js";
import { simCfnAlarmMetrics } from "./sim-cfn-alarm-metrics.js";
import { SimCfnAlarmValues } from "./sim-cfn-alarm-values.js";

/** The properties both alarm Resources have. */
type SimCfnAlarmSettings = Omit<
  SimPutCompositeAlarmCommandInput,
  "AlarmRule" | `ActionsSuppressor${string}`
>;

interface SimCfnAlarmPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads the CloudFormation properties of an alarm Resource into the request
 * PutMetricAlarm or PutCompositeAlarm takes.
 *
 * Nothing is decided here beyond the shapes the template wrote. An alarm a
 * stack deployed is created through the ordinary command, so it evaluates and
 * fires exactly as one an SDK caller asked for.
 */
export class SimCfnAlarmProperties {
  readonly #resource: SimCfnResource;
  readonly #values: SimCfnAlarmValues;

  constructor(properties: SimCfnAlarmPropertiesProperties) {
    this.#resource = properties.resource;
    this.#values = new SimCfnAlarmValues({
      logicalId: properties.resource.logicalId,
      properties: properties.properties,
    });
  }

  /**
   * The PutMetricAlarm request this Resource declares.
   */
  input(): SimPutMetricAlarmCommandInput {
    return {
      ...this.#settings(),
      Namespace: this.#values.string("Namespace"),
      MetricName: this.#values.string("MetricName"),
      Dimensions: this.#values.dimensions(),
      Statistic: this.#values.string("Statistic"),
      ExtendedStatistic: this.#values.string("ExtendedStatistic"),
      EvaluateLowSampleCountPercentile: this.#values.string(
        "EvaluateLowSampleCountPercentile",
      ),
      Metrics: simCfnAlarmMetrics(this.#values),
      ThresholdMetricId: this.#values.string("ThresholdMetricId"),
      Unit: this.#values.string("Unit"),
      Period: this.#values.number("Period"),
      EvaluationPeriods: this.#values.number("EvaluationPeriods"),
      DatapointsToAlarm: this.#values.number("DatapointsToAlarm"),
      Threshold: this.#values.number("Threshold"),
      ComparisonOperator: this.#values.string("ComparisonOperator"),
      TreatMissingData: this.#values.string("TreatMissingData"),
    };
  }

  /**
   * The PutCompositeAlarm request this Resource declares.
   */
  compositeInput(): SimPutCompositeAlarmCommandInput {
    return {
      ...this.#settings(),
      AlarmRule: this.#values.string("AlarmRule"),
    };
  }

  /**
   * The alarm name.
   *
   * An unnamed alarm is named after the stack and the logical ID, as real
   * CloudFormation names one, without the random tail a real physical ID
   * carries. An alarm name is the whole of its identity in a region, so a
   * template that leaves it out still has to deploy something a test can name
   * in `DescribeAlarms`.
   */
  alarmName(): string {
    return (
      this.#values.string("AlarmName") ??
      new SimCfnGeneratedResourceName({
        stackName: this.#resource.stackName,
        logicalId: this.#resource.logicalId,
        maximumLength: simCloudWatchMaximumNameLength,
      }).value
    );
  }

  #settings(): SimCfnAlarmSettings {
    return {
      AlarmName: this.alarmName(),
      AlarmDescription: this.#values.string("AlarmDescription"),
      ActionsEnabled: this.#values.boolean("ActionsEnabled"),
      OKActions: this.#values.strings("OKActions"),
      AlarmActions: this.#values.strings("AlarmActions"),
      InsufficientDataActions: this.#values.strings("InsufficientDataActions"),
      Tags: this.#values.nestedList("Tags")?.map((tag) => ({
        Key: tag.string("Key"),
        Value: tag.string("Value"),
      })),
    };
  }
}
