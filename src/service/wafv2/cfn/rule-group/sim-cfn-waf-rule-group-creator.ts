import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimWafRuleGroup } from "../../rule-group/sim-waf-rule-group.js";
import type { SimWafV2 } from "../../sim-wafv2.js";
import { simCfnWafResourceCommand } from "../sim-cfn-waf-resource-error.js";
import { simCfnWafRecordUnsimulated } from "../sim-cfn-waf-unsimulated.js";
import { wafRuleGroupResourceType } from "../sim-cfn-waf-resource-types.js";
import { SimCfnWafRuleGroupConfig } from "./sim-cfn-waf-rule-group-config.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnWafRuleGroupCreatorProperties {
  readonly wafV2: SimWafV2;
}

/**
 * Creates simulated rule groups from AWS::WAFv2::RuleGroup Resources.
 *
 * The rules are compiled by CreateRuleGroup. One this simulation cannot
 * evaluate is recorded on `stack.ignoredProperties`, and the group deploys
 * with the others.
 */
export class SimCfnWafRuleGroupCreator {
  readonly #wafV2: SimWafV2;

  constructor(properties: SimCfnWafRuleGroupCreatorProperties) {
    this.#wafV2 = properties.wafV2;
  }

  /**
   * Create the rule group an AWS::WAFv2::RuleGroup Resource describes.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimWafRuleGroup> {
    const input = new SimCfnWafRuleGroupConfig({
      resource,
      properties,
    }).createInput();

    return await simCfnWafResourceCommand(
      wafRuleGroupResourceType,
      resource.logicalId,
      async () => {
        const created = await this.#wafV2.createRuleGroup(
          { input },
          { ...options, holdsMissingReferences: true },
        );
        const arn = created.Summary?.ARN;

        assertDefined(
          arn,
          `sim WAFv2 rule group ARN for CloudFormation Resource ${
            resource.logicalId
          }`,
        );

        const ruleGroup = this.#wafV2.findRuleGroupByArn(arn);

        assertDefined(
          ruleGroup,
          `sim WAFv2 rule group ${arn} after CloudFormation creation`,
        );

        simCfnWafRecordUnsimulated(resource, ruleGroup);

        return ruleGroup;
      },
    );
  }

  /**
   * Delete the rule group an AWS::WAFv2::RuleGroup Resource created.
   */
  async delete(
    resource: SimCfnResource,
    ruleGroup: SimWafRuleGroup,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    await simCfnWafResourceCommand(
      wafRuleGroupResourceType,
      resource.logicalId,
      async () =>
        await this.#wafV2.deleteRuleGroup(
          {
            input: {
              Name: ruleGroup.name,
              Scope: ruleGroup.scope,
              Id: ruleGroup.id,
              LockToken: ruleGroup.lockToken,
            },
          },
          options,
        ),
    );
  }
}
