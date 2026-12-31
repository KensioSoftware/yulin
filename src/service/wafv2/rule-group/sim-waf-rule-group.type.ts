import type { SimWafRuleOverridesInput } from "../managed/sim-waf-managed-group.type.js";
import type { SimWafCustomResponseBodies } from "../web-acl/sim-waf-custom-response.type.js";
import type { SimWafRuleInput } from "../web-acl/sim-waf-rule.type.js";

/**
 * Minimal structural WAFv2 RuleGroupReferenceStatement.
 */
export interface SimWafRuleGroupReferenceStatementInput extends SimWafRuleOverridesInput {
  readonly ARN?: string | undefined;
}

/**
 * Everything a rule group is written with, on creation and on every update.
 */
export interface SimWafRuleGroupConfiguration {
  readonly rules?: readonly SimWafRuleInput[] | undefined;
  readonly customResponseBodies?: SimWafCustomResponseBodies | undefined;
  readonly visibilityConfig?: unknown;
  readonly description?: string | undefined;
}
