import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import { simCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import type { SimElbV2TargetGroup } from "../../target-group/sim-elbv2-target-group.js";
import { simCfnElbV2HealthCheckProperties } from "../target-group/sim-cfn-elbv2-health-check-properties.js";
import { simCfnElbV2RegisterTargets } from "../target-group/sim-cfn-elbv2-register-targets.js";
import { SimCfnElbV2TargetGroupProperties } from "../target-group/sim-cfn-elbv2-target-group-properties.js";
import { simCfnElbV2PropertyChanged } from "./sim-cfn-elbv2-replacement.js";

/**
 * One change to a deployed target group, and what it is applied with.
 */
interface SimCfnElbV2TargetGroupChange {
  readonly targetGroup: SimElbV2TargetGroup;
  readonly updated: SimCfnResource;
  readonly declared: SimCfnElbV2TargetGroupProperties;
  readonly context: SimCloudFormationResourceInPlaceUpdateContext;
  readonly options: SimCfnResourceCallerOptions;
}

/**
 * Applies a changed TargetGroup Resource to the deployed target group.
 *
 * The template is the desired state. A health check setting or an attribute it
 * no longer declares goes back to its default.
 */
export class SimCfnElbV2TargetGroupUpdater {
  private readonly elbV2: SimElbV2;

  constructor(elbV2: SimElbV2) {
    this.elbV2 = elbV2;
  }

  private static changed(
    { context }: SimCfnElbV2TargetGroupChange,
    ...names: readonly string[]
  ): boolean {
    return simCfnElbV2PropertyChanged(
      context.currentResolvedProperties,
      context.updatedResolvedProperties,
      ...names,
    );
  }

  /**
   * Apply the new Resource definition to the deployed target group.
   */
  async update(
    targetGroup: SimElbV2TargetGroup,
    updated: SimCfnResource,
    context: SimCloudFormationResourceInPlaceUpdateContext,
  ): Promise<void> {
    const declared = new SimCfnElbV2TargetGroupProperties({
      resource: updated,
      properties: context.updatedResolvedProperties,
    });
    const change = {
      targetGroup,
      updated,
      declared,
      context,
      options: simCfnResourceCallerOptions(context.caller),
    };

    declared.recordIgnoredProperties();

    await this.updateHealthCheck(change);
    await this.updateAttributes(change);
    await this.updateTargets(change);
  }

  private async updateHealthCheck(
    change: SimCfnElbV2TargetGroupChange,
  ): Promise<void> {
    const { targetGroup, declared, options } = change;

    if (
      !SimCfnElbV2TargetGroupUpdater.changed(
        change,
        ...simCfnElbV2HealthCheckProperties,
      )
    ) {
      return;
    }

    const input = declared.createTargetGroupInput();

    await this.elbV2.modifyTargetGroup(
      { input: { ...input, TargetGroupArn: targetGroup.arn } },
      options,
    );

    // ModifyTargetGroup leaves alone a setting it is not given.
    targetGroup.redeclareHealthCheck(input);
  }

  private async updateAttributes(
    change: SimCfnElbV2TargetGroupChange,
  ): Promise<void> {
    // Read whether or not they changed, so the new Resource records the
    // attributes it is deployed without.
    const attributes = change.declared.attributes();

    if (
      !SimCfnElbV2TargetGroupUpdater.changed(change, "TargetGroupAttributes")
    ) {
      return;
    }

    const { targetGroup, options } = change;

    await this.elbV2.modifyTargetGroupAttributes(
      {
        input: {
          TargetGroupArn: targetGroup.arn,
          Attributes: [
            ...targetGroup.targetType.attributes.map((attribute) => ({
              Key: attribute.key,
              Value: attribute.initial,
            })),
            ...attributes,
          ],
        },
      },
      options,
    );
  }

  /**
   * Take out the targets the deployed template declared, and register the ones
   * the new template does.
   *
   * The old ones go first, because a lambda target group has room for one
   * function. They come back if a new one is refused, since the rollback leaves
   * alone a Resource whose update never finished. A target registered by
   * anything other than the stack stays.
   */
  private async updateTargets(
    change: SimCfnElbV2TargetGroupChange,
  ): Promise<void> {
    const { targetGroup, updated, declared, context, options } = change;

    if (!SimCfnElbV2TargetGroupUpdater.changed(change, "Targets")) {
      return;
    }

    const deployed =
      new SimCfnElbV2TargetGroupProperties({
        resource: updated,
        properties: context.currentResolvedProperties,
      }).targets() ?? [];

    const held = targetGroup.registeredTargets;

    if (deployed.length > 0) {
      await this.elbV2.deregisterTargets(
        { input: { TargetGroupArn: targetGroup.arn, Targets: deployed } },
        options,
      );
    }

    try {
      await simCfnElbV2RegisterTargets(
        this.elbV2,
        updated,
        targetGroup,
        declared.targets(),
        options,
      );
    } catch (error) {
      targetGroup.restoreTargets(held);

      throw error;
    }
  }
}
