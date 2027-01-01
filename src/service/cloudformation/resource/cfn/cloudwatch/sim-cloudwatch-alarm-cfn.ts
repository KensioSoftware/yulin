import type { SimCloudWatchAnyAlarm } from "../../../../cloudwatch/alarm/sim-cloudwatch-alarm.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";

interface SimCloudWatchAlarmCfnProperties {
  readonly alarm: SimCloudWatchAnyAlarm;
  readonly type: string;
}

/**
 * CloudFormation-facing values for a simulated CloudWatch alarm of either type.
 */
export class SimCloudWatchAlarmCfn implements SimCfnResourceValueAdapter {
  readonly #alarm: SimCloudWatchAnyAlarm;
  readonly #type: string;

  constructor(properties: SimCloudWatchAlarmCfnProperties) {
    this.#alarm = properties.alarm;
    this.#type = properties.type;
  }

  /**
   * Ref returns the alarm name.
   */
  refValue(): SimCfnTemplateValue {
    return this.#alarm.name;
  }

  /**
   * The attributes of either alarm Resource.
   *
   * `Arn` is the only one the Resource publishes, and it is the form an SNS
   * topic policy names when it grants CloudWatch permission to publish.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    if (attributeName === "Arn") {
      return this.#alarm.arn;
    }

    throw new Error(`Unsupported ${this.#type} attribute ${attributeName}`);
  }
}
