import type { SimWafStatementInput } from "../statement/sim-waf-statement.type.js";
import type { SimWafActionInput } from "../web-acl/sim-waf-action.type.js";

/**
 * Minimal structural WAFv2 ManagedRuleGroupStatement.
 *
 * The members Yulin does not simulate are declared here rather than left out,
 * so a rule whose statement names one is held and reported by name.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/Interface/ManagedRuleGroupStatement/
 */
export interface SimWafManagedRuleGroupStatementInput extends SimWafRuleOverridesInput {
  readonly VendorName?: string | undefined;
  readonly Name?: string | undefined;
  readonly Version?: string | undefined;
  readonly ScopeDownStatement?: SimWafStatementInput | undefined;
  readonly ManagedRuleGroupConfigs?: readonly unknown[] | undefined;
}

/**
 * The actions a rule group statement sets some of the group's rules to.
 */
export interface SimWafRuleOverridesInput {
  readonly RuleActionOverrides?:
    | readonly SimWafRuleActionOverrideInput[]
    | undefined;
  readonly ExcludedRules?: readonly SimWafExcludedRuleInput[] | undefined;
}

/**
 * Minimal structural WAFv2 ExcludedRule, which sets one rule to count.
 */
export interface SimWafExcludedRuleInput {
  readonly Name?: string | undefined;
}

/**
 * One rule of a rule group set to an action of the reader's choosing.
 */
export interface SimWafRuleActionOverrideInput {
  readonly Name?: string | undefined;
  readonly ActionToUse?: SimWafActionInput | undefined;
}

/**
 * Minimal structural WAFv2 OverrideAction, which a rule group statement
 * carries in place of an action.
 */
export interface SimWafOverrideActionInput {
  readonly None?: unknown;
  readonly Count?: unknown;
}
