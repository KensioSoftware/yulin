import type { SimWafRuleGroup } from "../../../../wafv2/rule-group/sim-waf-rule-group.js";
import type { SimCfnTemplateValue } from "../../../template/value/sim-cfn-template-value.js";
import type { SimCfnResourceValueAdapter } from "../sim-cfn-resource-value-adapter.js";
import { simWafPhysicalId } from "./sim-wafv2-resource-cfn.js";

interface SimWafRuleGroupCfnProperties {
  readonly ruleGroup: SimWafRuleGroup;
}

/**
 * CloudFormation-facing values for a simulated rule group.
 */
export class SimWafRuleGroupCfn implements SimCfnResourceValueAdapter {
  readonly #ruleGroup: SimWafRuleGroup;

  constructor(properties: SimWafRuleGroupCfnProperties) {
    this.#ruleGroup = properties.ruleGroup;
  }

  /**
   * AWS::WAFv2::RuleGroup Ref returns the physical id, which is
   * `<name>|<id>|<scope>`.
   */
  refValue(): SimCfnTemplateValue {
    return simWafPhysicalId(this.#ruleGroup);
  }

  /**
   * The attributes a rule group publishes. A web ACL's rule names the group by
   * its `Arn`.
   */
  attributeValue(attributeName: string): SimCfnTemplateValue {
    switch (attributeName) {
      case "Arn": {
        return this.#ruleGroup.arn;
      }
      case "Id": {
        return this.#ruleGroup.id;
      }
      case "LabelNamespace": {
        return this.#ruleGroup.labelNamespace;
      }
      default: {
        throw new Error(
          `Unsupported AWS::WAFv2::RuleGroup attribute ${attributeName}`,
        );
      }
    }
  }
}
