import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimCfnServiceResourceFactory } from "../../cloudformation/resource/factory/sim-cfn-resource-factory.type.js";
import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
  SimCloudFormationResourceDeleteContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import { SimCfnResourceRetention } from "../../cloudformation/resource/delete/sim-cfn-resource-retention.js";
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
   * then sees no dependency, and can reach the named alarm first. The composite
   * alarms the same operation deletes go before this one, because CloudWatch
   * keeps an alarm that a composite alarm names.
   */
  async delete(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceDeleteContext,
  ): Promise<void> {
    requiredAlarmResourceType(resourceTypeName, " deletion");

    await this.#deleteAfterParents(resource, context, new Set());
  }

  /**
   * Delete the composite alarms naming an alarm, then the alarm.
   *
   * Alarms already visited are passed over. Composite alarms that name each
   * other then reach CloudWatch, which refuses to delete them.
   */
  async #deleteAfterParents(
    resource: SimCfnResource,
    context: SimCloudFormationResourceDeleteContext,
    visited: Set<SimCfnResource>,
  ): Promise<void> {
    visited.add(resource);

    const alarm = resource.simResource as SimCloudWatchAnyAlarm | undefined;

    assertDefined(
      alarm,
      `sim CloudWatch alarm for CloudFormation Resource ${resource.logicalId}`,
    );

    const { deleting = [] } = context;

    for (const parent of deleting) {
      if (
        !visited.has(parent) &&
        isToBeDeleted(parent, context) &&
        names(parent, alarm.name)
      ) {
        // oxlint-disable-next-line no-await-in-loop
        await this.#deleteAfterParents(parent, context, visited);
      }
    }

    await this.#alarmCreator.delete(
      alarm,
      simCfnResourceCallerOptions(context.caller),
    );
  }
}

/** Whether the operation has still to delete a Resource. */
function isToBeDeleted(
  resource: SimCfnResource,
  {
    retention = new SimCfnResourceRetention(),
  }: SimCloudFormationResourceDeleteContext,
): boolean {
  return !resource.deleteComplete && !retention.retains(resource);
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
