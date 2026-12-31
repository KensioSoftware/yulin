import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCloudWatchAnyAlarm } from "../../alarm/sim-cloudwatch-alarm.js";
import type { SimCloudWatch } from "../../sim-cloudwatch.js";
import { SimCfnAlarmProperties } from "./sim-cfn-alarm-properties.js";
import {
  ignoreUnsimulatedSimCfnAlarmProperties,
  type SimCfnAlarmResourceType,
} from "./sim-cfn-alarm-property-rules.js";
import {
  skippingUnsimulatedSimCfnAlarm,
  withoutUnsimulatedSimCfnAlarmActions,
} from "./sim-cfn-alarm-support.js";

interface SimCfnAlarmCreatorProperties {
  readonly cloudWatch: SimCloudWatch;
}

/**
 * Creates simulated alarms from AWS::CloudWatch::Alarm and
 * AWS::CloudWatch::CompositeAlarm Resources.
 *
 * Each goes through the ordinary command, so an alarm a template deployed is
 * the same thing an SDK caller would have got, with the same validation and the
 * same evaluation. The forms the command refuses for being absent here skip the
 * alarm, and a template using one still deploys.
 */
export class SimCfnAlarmCreator {
  readonly #cloudWatch: SimCloudWatch;

  constructor(properties: SimCfnAlarmCreatorProperties) {
    this.#cloudWatch = properties.cloudWatch;
  }

  /**
   * Create the alarm a Resource declares.
   */
  async create(
    resourceType: SimCfnAlarmResourceType,
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimCloudWatchAnyAlarm> {
    if (properties["EvaluationCriteria"] !== undefined) {
      throw new Error(
        `Unsupported sim CloudWatch CloudFormation alarm ` +
          `${resource.logicalId}: PromQL alarms are not simulated`,
      );
    }

    const read = new SimCfnAlarmProperties({ resource, properties });
    const alarmName = read.alarmName();

    await skippingUnsimulatedSimCfnAlarm(resource.logicalId, async () => {
      await (resourceType === "Alarm"
        ? this.#cloudWatch.putMetricAlarm(
            {
              input: withoutUnsimulatedSimCfnAlarmActions(
                read.input(),
                resource,
              ),
            },
            options,
          )
        : this.#cloudWatch.putCompositeAlarm(
            {
              input: withoutUnsimulatedSimCfnAlarmActions(
                read.compositeInput(),
                resource,
              ),
            },
            options,
          ));
    });

    ignoreUnsimulatedSimCfnAlarmProperties(resourceType, properties, resource);

    const alarm =
      this.#cloudWatch.findAlarm(alarmName) ??
      this.#cloudWatch.findCompositeAlarm(alarmName);

    assertDefined(
      alarm,
      `sim CloudWatch alarm ${alarmName} after CloudFormation creation`,
    );

    return alarm;
  }

  /**
   * Delete an alarm created from a Resource.
   *
   * DeleteAlarms takes its scheduled evaluation back off the clock as well as
   * removing it, which is what lets a torn-down stack settle rather than
   * leaving an alarm waking up to read a metric nothing watches.
   */
  async delete(
    alarm: SimCloudWatchAnyAlarm,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    await this.#cloudWatch.deleteAlarms(
      { input: { AlarmNames: [alarm.name] } },
      options,
    );
  }
}
