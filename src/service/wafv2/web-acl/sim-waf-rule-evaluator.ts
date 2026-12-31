import { compileSimWafManagedRuleGroup } from "../managed/sim-waf-managed-group-statement.js";
import { compileSimWafRuleGroupReference } from "../rule-group/sim-waf-rule-group-reference.js";
import { simWafForwardedHeaderNames } from "../statement/sim-waf-nested-statements.js";
import type { SimWafMatcher } from "../statement/sim-waf-field-match.js";
import { refuseJoinedSimWafRateBased } from "../statement/sim-waf-rate-based-input.js";
import {
  compileSimWafRateBasedStatement,
  type SimWafRateLimit,
} from "../statement/sim-waf-rate-based.js";
import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";
import {
  compileSimWafStatement,
  simWafNamesRuleGroup,
  type SimWafStatementScope,
} from "../statement/sim-waf-statement.js";
import type { SimWafStatementInput } from "../statement/sim-waf-statement.type.js";
import { SimWafAction } from "./sim-waf-action.js";
import type {
  SimWafCompiledRule,
  SimWafRuleInput,
  SimWafRuleScope,
} from "./sim-waf-rule.type.js";

/**
 * Compile what one rule does with a request.
 *
 * A rule reading a forwarded address is not applied to a request missing the
 * header, which is decided here because it covers the whole of the rule.
 */
export function compileSimWafRuleEvaluator(
  input: SimWafRuleInput,
  ruleName: string,
  scope: SimWafRuleScope,
): SimWafCompiledRule {
  const compiled = compileRule(input, ruleName, scope);
  const headerNames = simWafForwardedHeaderNames(input.Statement);

  return {
    ...compiled,
    evaluate: (request): SimWafAction | undefined =>
      headerNames.every((name) => request.headers.has(name))
        ? compiled.evaluate(request)
        : undefined,
  };
}

/**
 * Compile a rule by which of the two kinds it is.
 *
 * A rule naming a rule group is the one rule that decides by something other
 * than its own action. Real WAFv2 draws the same line: a rule carries an
 * `Action`, or it names a rule group and carries an `OverrideAction`.
 */
function compileRule(
  input: SimWafRuleInput,
  ruleName: string,
  scope: SimWafRuleScope,
): SimWafCompiledRule {
  const { Statement: statement } = input;

  if (statement !== undefined && simWafNamesRuleGroup(statement)) {
    return compileGroupRule(input, statement, ruleName, scope);
  }

  if (input.OverrideAction !== undefined) {
    invalidSimWafRule(
      ruleName,
      "An OverrideAction applies to a rule group statement, and this rule " +
        "names no rule group",
    );
  }

  const action = SimWafAction.read(
    input.Action,
    ruleName,
    scope.customResponseBodies,
  );

  if (action.kind === "ALLOW" && statement?.RateBasedStatement !== undefined) {
    invalidSimWafRule(
      ruleName,
      "A rate-based rule takes any action except Allow",
    );
  }

  const { matches, limitedAddresses } = compileRuleStatement(statement, {
    ...scope,
    ruleName,
  });

  return {
    evaluate: (request) => (matches(request) ? action : undefined),
    limitedAddresses,
  };
}

/**
 * Compile a rule that runs a rule group.
 */
function compileGroupRule(
  input: SimWafRuleInput,
  statement: SimWafStatementInput,
  ruleName: string,
  scope: SimWafRuleScope,
): SimWafCompiledRule {
  refuseGroupRuleMembers(input, statement, ruleName);

  const overrideAction = input.OverrideAction;
  const reference = statement.RuleGroupReferenceStatement;

  if (reference !== undefined) {
    return compileSimWafRuleGroupReference({
      statement: reference,
      overrideAction,
      ruleName,
      scope,
    });
  }

  return {
    evaluate: compileSimWafManagedRuleGroup({
      statement: statement.ManagedRuleGroupStatement ?? {},
      overrideAction,
      ruleName,
      scope,
    }),
  };
}

function refuseGroupRuleMembers(
  input: SimWafRuleInput,
  statement: SimWafStatementInput,
  ruleName: string,
): void {
  if (input.Action !== undefined) {
    invalidSimWafRule(
      ruleName,
      "A rule naming a rule group takes an OverrideAction rather than an " +
        "Action, since the action comes from the rule inside the group " +
        "that claimed the request",
    );
  }

  if ((input.RuleLabels ?? []).length > 0) {
    invalidSimWafRule(
      ruleName,
      "A rule naming a rule group takes no RuleLabels, since the labels come " +
        "from the rules inside the group",
    );
  }

  const kinds = Object.values(statement).filter((kind) => kind !== undefined);

  if (kinds.length > 1) {
    invalidSimWafRule(
      ruleName,
      "A rule group statement is the whole of a rule's statement, and cannot " +
        "be joined to another one",
    );
  }
}

/**
 * Compile the statement a rule carries.
 *
 * A `RateBasedStatement` is compiled here rather than wherever a statement is
 * met, because it is the whole of a rule's statement on real WAFv2 and holds
 * the counts that rule has taken. Being the whole of it is checked here too,
 * since dispatching on the member would otherwise read past a statement kind
 * written beside it. Nesting one is refused where the nesting would have
 * happened.
 */
function compileRuleStatement(
  statement: SimWafStatementInput | undefined,
  scope: SimWafStatementScope,
): SimWafRateLimit {
  if (statement === undefined) {
    return matcherAlone(compileSimWafStatement(statement, scope));
  }

  refuseJoinedSimWafRateBased(statement, scope.ruleName);

  const rateBased = statement.RateBasedStatement;

  return rateBased === undefined
    ? matcherAlone(compileSimWafStatement(statement, scope))
    : compileSimWafRateBasedStatement(rateBased, scope);
}

function matcherAlone(matches: SimWafMatcher): SimWafRateLimit {
  return { matches, limitedAddresses: undefined };
}
