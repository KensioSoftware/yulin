import { SimWafNonexistentItemException } from "../error/sim-wafv2.error.js";
import { simWafEvaluateRules } from "../evaluate/sim-waf-evaluate-rules.js";
import { simWafGroupCountsEverything } from "../managed/sim-waf-managed-group-input.js";
import type { SimWafOverrideActionInput } from "../managed/sim-waf-managed-group.type.js";
import { simWafRuleActionOverrides } from "../managed/sim-waf-managed-rule-overrides.js";
import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";
import { SimWafAction } from "../web-acl/sim-waf-action.js";
import type { SimWafRule } from "../web-acl/sim-waf-rule.js";
import type {
  SimWafCompiledRule,
  SimWafRuleScope,
} from "../web-acl/sim-waf-rule.type.js";
import type { SimWafRuleGroup } from "./sim-waf-rule-group.js";
import type {
  SimWafRuleGroupConfiguration,
  SimWafRuleGroupReferenceStatementInput,
} from "./sim-waf-rule-group.type.js";

interface SimWafRuleGroupReferenceProperties {
  readonly statement: SimWafRuleGroupReferenceStatementInput;
  readonly overrideAction: SimWafOverrideActionInput | undefined;
  readonly ruleName: string;
  readonly scope: SimWafRuleScope;
}

/**
 * Compile a rule that runs a rule group of the reader's own.
 *
 * The group's rules run in their own priority order. The first of them to
 * claim the request with a terminating action ends the group, and its action
 * goes to the web ACL. An `OverrideAction` of `Count` turns that action into a
 * count. The rules that counted leave their labels and headers either way.
 */
export function compileSimWafRuleGroupReference(
  properties: SimWafRuleGroupReferenceProperties,
): SimWafCompiledRule {
  const { statement, ruleName, scope } = properties;
  const group = requiredRuleGroup(statement.ARN, ruleName, scope);
  const isCounting = simWafGroupCountsEverything(
    properties.overrideAction,
    ruleName,
  );
  const overrides = simWafRuleActionOverrides(
    statement,
    ruleName,
    scope.customResponseBodies,
  );

  refuseUnknownOverrides(overrides, group, ruleName);

  const running = new SimWafRunningRuleGroup(group);

  return {
    groupRules: () => running.rules(),
    evaluate: (request): SimWafAction | undefined => {
      const { action, countedRuleNames, insertedHeaders } = simWafEvaluateRules(
        running.rules(),
        request,
        overrides,
      );

      if (action !== undefined) {
        // A group set to count keeps the headers of the rules that counted and
        // drops those of the action it overrides.
        return isCounting
          ? SimWafAction.counted(
              insertedHeaders.slice(
                0,
                insertedHeaders.length - action.insertHeaders.length,
              ),
            )
          : action.inserting(insertedHeaders);
      }

      return countedRuleNames.length === 0
        ? undefined
        : SimWafAction.counted(insertedHeaders);
    },
  };
}

/**
 * The rules of a group as one web ACL runs them, with that web ACL's own rate
 * limit counts.
 *
 * They are compiled again once the group has been written over.
 */
class SimWafRunningRuleGroup {
  readonly #group: SimWafRuleGroup;

  #configuration: SimWafRuleGroupConfiguration;
  #rules: readonly SimWafRule[];

  constructor(group: SimWafRuleGroup) {
    this.#group = group;
    this.#configuration = group.configuration;
    this.#rules = group.compiledRules();
  }

  rules(): readonly SimWafRule[] {
    if (this.#configuration !== this.#group.configuration) {
      this.#configuration = this.#group.configuration;
      this.#rules = this.#group.compiledRules();
    }

    return this.#rules;
  }
}

function requiredRuleGroup(
  arn: string | undefined,
  ruleName: string,
  scope: SimWafRuleScope,
): SimWafRuleGroup {
  if (arn === undefined) {
    invalidSimWafRule(ruleName, "A RuleGroupReferenceStatement needs an ARN");
  }

  const group = scope.ruleGroups.findByArn(arn);

  if (group === undefined) {
    throw new SimWafNonexistentItemException(
      `AWS WAF couldn't perform the operation because your resource doesn't ` +
        `exist: the rule ${ruleName} refers to the rule group ${arn}.`,
    );
  }

  return group;
}

/**
 * Refuse an override of a rule the group does not hold.
 */
function refuseUnknownOverrides(
  overrides: ReadonlyMap<string, SimWafAction>,
  group: SimWafRuleGroup,
  ruleName: string,
): void {
  const unknown = overrides.keys().find((name) => !group.ruleNames().has(name));

  if (unknown !== undefined) {
    invalidSimWafRule(
      ruleName,
      `The rule group ${group.name} holds no rule named ${unknown} to override`,
    );
  }
}
