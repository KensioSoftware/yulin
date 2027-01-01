import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimElbV2AttributeView } from "../../attribute/sim-elbv2-attribute-set.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import type { SimElbV2Stores } from "../../sim-elbv2-stores.js";
import type { SimElbV2TargetGroup } from "../../target-group/sim-elbv2-target-group.js";
import { simCfnElbV2RegisterTargets } from "./sim-cfn-elbv2-register-targets.js";
import { SimCfnElbV2TargetGroupProperties } from "./sim-cfn-elbv2-target-group-properties.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnElbV2TargetGroupCreatorProperties {
  readonly elbV2: SimElbV2;
  readonly stores: SimElbV2Stores;
}

/**
 * Creates simulated target groups from
 * AWS::ElasticLoadBalancingV2::TargetGroup Resources.
 *
 * A declared `Targets` list is registered as part of creating the group, which
 * is what real CloudFormation does, so a stack declaring a Lambda target has a
 * group that routes as soon as it has deployed rather than one waiting for a
 * RegisterTargets call the stack never makes.
 */
export class SimCfnElbV2TargetGroupCreator {
  private readonly elbV2: SimElbV2;
  private readonly stores: SimElbV2Stores;

  constructor(properties: SimCfnElbV2TargetGroupCreatorProperties) {
    this.elbV2 = properties.elbV2;
    this.stores = properties.stores;
  }

  /**
   * Create a target group from a TargetGroup Resource.
   *
   * A group whose attributes or targets are refused is taken out again. Its
   * name is then free for a corrected template.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimElbV2TargetGroup> {
    const declared = new SimCfnElbV2TargetGroupProperties({
      resource,
      properties,
    });
    const input = declared.createTargetGroupInput();

    declared.recordIgnoredProperties();

    await this.elbV2.createTargetGroup({ input }, options);

    const targetGroup = this.stores.targetGroups.requireByName(declared.name());

    try {
      await this.setAttributes(targetGroup, declared.attributes(), options);
      await simCfnElbV2RegisterTargets(
        this.elbV2,
        resource,
        targetGroup,
        declared.targets(),
        options,
      );
    } catch (error) {
      this.stores.targetGroups.remove(targetGroup);

      throw error;
    }

    return targetGroup;
  }

  /**
   * Delete a target group created from a TargetGroup Resource.
   *
   * DeleteTargetGroup refuses a group a listener or rule still forwards to, so
   * a group comes down after the listeners naming it, which the teardown order
   * arranges.
   */
  async delete(
    targetGroup: SimElbV2TargetGroup,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    await this.elbV2.deleteTargetGroup(
      { input: { TargetGroupArn: targetGroup.arn } },
      options,
    );
  }

  /**
   * Set the attributes the Resource declared, if it declared any.
   */
  private async setAttributes(
    targetGroup: SimElbV2TargetGroup,
    attributes: readonly SimElbV2AttributeView[],
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    if (attributes.length === 0) {
      return;
    }

    await this.elbV2.modifyTargetGroupAttributes(
      { input: { TargetGroupArn: targetGroup.arn, Attributes: attributes } },
      options,
    );
  }
}
