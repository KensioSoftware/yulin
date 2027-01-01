import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import { simCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimElbV2ListenerRule } from "../../listener/rule/sim-elbv2-listener-rule.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import { SimCfnElbV2ListenerRuleProperties } from "../rule/sim-cfn-elbv2-listener-rule-properties.js";
import { simCfnElbV2PropertyChanged } from "./sim-cfn-elbv2-replacement.js";

/**
 * Apply a changed ListenerRule Resource to the deployed rule.
 *
 * A changed priority is a SetRulePriorities request of its own, because
 * ModifyRule takes none. Each rule moves by itself. Two rules swapping
 * priorities in one template therefore fail on the priority the other still
 * holds, as they do on AWS.
 */
export async function simCfnElbV2UpdateListenerRule(
  elbV2: SimElbV2,
  rule: SimElbV2ListenerRule,
  updated: SimCfnResource,
  context: SimCloudFormationResourceInPlaceUpdateContext,
): Promise<void> {
  const { currentResolvedProperties, updatedResolvedProperties } = context;
  const options = simCfnResourceCallerOptions(context.caller);
  const declared = new SimCfnElbV2ListenerRuleProperties({
    resource: updated,
    properties: updatedResolvedProperties,
  });
  const input = declared.createRuleInput();

  declared.recordIgnoredProperties();

  if (
    simCfnElbV2PropertyChanged(
      currentResolvedProperties,
      updatedResolvedProperties,
      "Priority",
    )
  ) {
    await elbV2.setRulePriorities(
      {
        input: {
          RulePriorities: [{ RuleArn: rule.arn, Priority: input.Priority }],
        },
      },
      options,
    );
  }

  await elbV2.modifyRule(
    {
      input: {
        RuleArn: rule.arn,
        Conditions: input.Conditions,
        Actions: input.Actions,
        // ModifyRule leaves alone the transforms it is not given.
        ...(input.Transforms === undefined
          ? { ResetTransforms: true }
          : { Transforms: input.Transforms }),
      },
    },
    options,
  );
}
