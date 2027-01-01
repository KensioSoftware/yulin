import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimCfnServiceResourceFactory } from "../../cloudformation/resource/factory/sim-cfn-resource-factory.type.js";
import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
  SimCloudFormationResourceDeleteContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import { simCfnResourceCallerOptions } from "../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type {
  SimCloudWatchAnyAlarm,
  SimCloudWatchCompositeAlarm,
} from "../alarm/sim-cloudwatch-alarm.js";
import type { SimCloudWatch } from "../sim-cloudwatch.js";
import { SimCfnAlarmCreator } from "./alarm/sim-cfn-alarm-creator.js";
import type { SimCfnAlarmResourceType } from "./alarm/sim-cfn-alarm-property-rules.js";

interface SimCloudWatchCfnResourceFactoryProperties {
  readonly cloudWatch: SimCloudWatch;
}

/**
 * CloudFormation Resource factory for simulated CloudWatch resources.
 *
 * AWS::CloudWatch::Alarm and AWS::CloudWatch::CompositeAlarm are the Resource
 * types here. An anomaly detector needs a trained model, and a dashboard is a
 * picture nothing in a test can read.
 */
export class SimCloudWatchCfnResourceFactory implements SimCfnServiceResourceFactory {
  readonly #alarmCreator: SimCfnAlarmCreator;

  constructor(properties: SimCloudWatchCfnResourceFactoryProperties) {
    this.#alarmCreator = new SimCfnAlarmCreator({
      cloudWatch: properties.cloudWatch,
    });
  }

  /**
   * Create a simulated CloudWatch resource from a CloudFormation Resource.
   */
  create(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceCreateContext,
  ): Promise<object | undefined> {
    return this.#alarmCreator.create(
      requiredAlarmResourceType(resourceTypeName, ""),
      resource,
      context.resolvedProperties ?? resource.properties,
      simCfnResourceCallerOptions(context.caller),
    );
  }

  /**
   * Delete a simulated CloudWatch resource created from a CloudFormation
   * Resource.
   *
   * A rule can name an alarm of its own stack as plain text. CloudFormation
   * then sees no dependency, and deletes both alarms at once. The composite
   * alarms being deleted alongside this one go first, because CloudWatch keeps
   * an alarm that a composite alarm names.
   */
  async delete(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceDeleteContext,
  ): Promise<void> {
    requiredAlarmResourceType(resourceTypeName, " deletion");

    const alarm = resource.simResource as SimCloudWatchAnyAlarm | undefined;

    assertDefined(
      alarm,
      `sim CloudWatch alarm for CloudFormation Resource ${resource.logicalId}`,
    );

    for (const parent of context.resources.values()) {
      if (isBeingDeleted(parent) && names(parent, alarm.name)) {
        // oxlint-disable-next-line no-await-in-loop
        await this.delete("CompositeAlarm", parent, context);
      }
    }

    await this.#alarmCreator.delete(
      alarm,
      simCfnResourceCallerOptions(context.caller),
    );
  }
}

function isBeingDeleted(resource: SimCfnResource): boolean {
  return resource.status === "DELETE_IN_PROGRESS";
}

/** Whether a Resource is a composite alarm with a rule naming an alarm. */
function names(resource: SimCfnResource, alarmName: string): boolean {
  if (resource.type !== "AWS::CloudWatch::CompositeAlarm") {
    return false;
  }

  const composite = resource.simResource as
    | SimCloudWatchCompositeAlarm
    | undefined;

  return composite?.definition.rule.children.includes(alarmName) ?? false;
}

function requiredAlarmResourceType(
  resourceTypeName: string,
  operationSuffix: string,
): SimCfnAlarmResourceType {
  if (resourceTypeName === "Alarm" || resourceTypeName === "CompositeAlarm") {
    return resourceTypeName;
  }

  throw new Error(
    `Unsupported sim CloudWatch CloudFormation Resource ` +
      `${resourceTypeName}${operationSuffix}`,
  );
}
