import type { SimCreateRuleGroupCommandInput } from "../../command/rule-group/rule-group.command.js";
import type { SimWafCustomResponseBodies } from "../../web-acl/sim-waf-custom-response.type.js";
import { SimCfnWafResourceConfig } from "../sim-cfn-waf-resource-config.js";
import { wafRuleGroupResourceType } from "../sim-cfn-waf-resource-types.js";

/**
 * Reads an AWS::WAFv2::RuleGroup Resource into what CreateRuleGroup takes.
 *
 * CloudFormation spells a rule group the way the API spells it, so the rules
 * go over as the template wrote them.
 */
export class SimCfnWafRuleGroupConfig extends SimCfnWafResourceConfig {
  protected override get resourceType(): string {
    return wafRuleGroupResourceType;
  }

  /**
   * The input the rule group this Resource describes is created from.
   */
  createInput(): SimCreateRuleGroupCommandInput {
    return {
      Name: this.name(),
      Scope: this.scope(),
      Description: this.description(),
      Tags: this.tags(),
      Capacity: this.capacity(),
      Rules: this.rules(),
      VisibilityConfig: this.value("VisibilityConfig"),
      CustomResponseBodies: this.value("CustomResponseBodies") as
        | SimWafCustomResponseBodies
        | undefined,
    };
  }

  /**
   * The capacity, which a template can write as a number or as its digits.
   * Anything else is no number, and creating the group refuses it.
   */
  private capacity(): number | undefined {
    const capacity = this.value("Capacity");

    if (capacity === undefined) {
      return undefined;
    }

    return typeof capacity === "string" || typeof capacity === "number"
      ? Number(capacity)
      : NaN;
  }
}
