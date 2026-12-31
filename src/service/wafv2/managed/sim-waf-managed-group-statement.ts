import { compileSimWafStatement } from "../statement/sim-waf-statement.js";
import { SimWafAction } from "../web-acl/sim-waf-action.js";
import type { SimWafHeader } from "../web-acl/sim-waf-custom-response.type.js";
import type {
  SimWafRuleEvaluator,
  SimWafRuleScope,
} from "../web-acl/sim-waf-rule.type.js";
import {
  requiredSimWafManagedRuleGroup,
  simWafGroupCountsEverything,
} from "./sim-waf-managed-group-input.js";
import { simWafDeclaredGroupLabels } from "./sim-waf-managed-declaration.js";
import {
  simWafAddGroupLabels,
  simWafManagedRuleActions,
} from "./sim-waf-managed-rule-actions.js";
import { simWafManagedRuleOverrides } from "./sim-waf-managed-rule-overrides.js";
import type {
  SimWafManagedRuleGroupStatementInput,
  SimWafOverrideActionInput,
} from "./sim-waf-managed-group.type.js";
import { simWafManagedRequestParts } from "./sim-waf-managed-request.js";

interface SimWafManagedRuleGroupProperties {
  readonly statement: SimWafManagedRuleGroupStatementInput;
  readonly overrideAction: SimWafOverrideActionInput | undefined;
  readonly ruleName: string;
  readonly scope: SimWafRuleScope;
}

/**
 * Compile a rule that names an AWS managed rule group.
 *
 * The group's rules run in the order AWS evaluates them, and the first of them
 * whose action terminates decides the request. A rule that matches adds its
 * label whatever action it ends up taking, which is what lets the tuning
 * pattern work: the group runs in count mode, labels what it would have
 * blocked, and a rule of the reader's own blocks on the label.
 *
 * The two overrides act at different points. `RuleActionOverrides` sets what a
 * named rule does. An override action of `Count` leaves the group to run as it
 * would and turns the action it ends on into a count. The first rule to block
 * still ends the group, and the rules after it add no labels.
 */
export function compileSimWafManagedRuleGroup(
  properties: SimWafManagedRuleGroupProperties,
): SimWafRuleEvaluator {
  const { statement, ruleName, scope } = properties;
  const group = requiredSimWafManagedRuleGroup(statement, ruleName);
  const actions = simWafManagedRuleActions({
    ruleName,
    overrides: simWafManagedRuleOverrides(
      statement,
      group,
      ruleName,
      scope.customResponseBodies,
    ),
  });
  const isCounting = simWafGroupCountsEverything(
    properties.overrideAction,
    ruleName,
  );
  const scopeDown =
    statement.ScopeDownStatement === undefined
      ? undefined
      : compileSimWafStatement(statement.ScopeDownStatement, {
          ...scope,
          ruleName,
        });

  const { managedRules } = scope;

  return (request): SimWafAction | undefined => {
    // A scope-down statement decides whether the group sees the request at
    // all, so a request it does not claim picks up no label from the group.
    if (scopeDown !== undefined && !scopeDown(request)) {
      return undefined;
    }

    const parts = simWafManagedRequestParts(request);
    const declared = managedRules.declared(request);
    const countedHeaders: SimWafHeader[] = [];
    let hasMatched = false;

    simWafAddGroupLabels(
      request,
      group,
      simWafDeclaredGroupLabels(declared, group.name),
    );

    for (const rule of group.rules) {
      if (!declared.matches.has(rule.name) && rule.detects?.(parts) !== true) {
        continue;
      }

      simWafAddGroupLabels(request, group, [
        rule.label,
        ...(rule.labels ?? []),
      ]);

      const action = actions.of(rule).resolvedFor(request);

      hasMatched = true;

      if (action.isTerminating) {
        // The group ends here whichever way its result is taken. A group set
        // to count only changes what the web ACL does with the action.
        return isCounting
          ? SimWafAction.counted(countedHeaders)
          : action.inserting([...countedHeaders, ...action.insertHeaders]);
      }

      countedHeaders.push(...action.insertHeaders);
    }

    return hasMatched ? SimWafAction.counted(countedHeaders) : undefined;
  };
}
