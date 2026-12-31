import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";
import { SimWafAction } from "../web-acl/sim-waf-action.js";
import type { SimWafCustomResponseBodies } from "../web-acl/sim-waf-custom-response.type.js";
import type {
  SimWafManagedRuleGroupStatementInput,
  SimWafRuleOverridesInput,
} from "./sim-waf-managed-group.type.js";
import { findSimWafManagedRule } from "./sim-waf-managed-rule-groups.js";
import type { SimWafManagedRuleGroupDefinition } from "./sim-waf-managed-rule.type.js";

/**
 * Read the actions a managed rule group statement sets its named rules to.
 *
 * An override naming a rule the group does not hold is refused. A typo there
 * would otherwise leave the rule it meant to set to `Count` still blocking,
 * which is the failure this whole mechanism exists to avoid.
 */
export function simWafManagedRuleOverrides(
  statement: SimWafManagedRuleGroupStatementInput,
  group: SimWafManagedRuleGroupDefinition,
  ruleName: string,
  bodies: SimWafCustomResponseBodies,
): ReadonlyMap<string, SimWafAction> {
  const overrides = simWafRuleActionOverrides(statement, ruleName, bodies);
  const unknown = overrides
    .keys()
    .find((name) => findSimWafManagedRule(name)?.group.name !== group.name);

  if (unknown !== undefined) {
    invalidSimWafRule(
      ruleName,
      `The rule group ${group.name} holds no rule named ${unknown} ` +
        `to override`,
    );
  }

  return overrides;
}

/**
 * Read the actions a rule group statement sets rules to, by rule name.
 *
 * `ExcludedRules` is the older way to write an override to `Count`, and AWS
 * still takes it.
 */
export function simWafRuleActionOverrides(
  statement: SimWafRuleOverridesInput,
  ruleName: string,
  bodies: SimWafCustomResponseBodies,
): ReadonlyMap<string, SimWafAction> {
  const excluded = (statement.ExcludedRules ?? []).map((rule) => ({
    Name: rule.Name,
    ActionToUse: { Count: {} },
  }));

  return new Map(
    [...excluded, ...(statement.RuleActionOverrides ?? [])].map((override) => [
      String(override.Name),
      SimWafAction.read(override.ActionToUse, ruleName, bodies),
    ]),
  );
}
