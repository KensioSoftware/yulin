import { requireSimWafReferencedResource } from "../resource/sim-waf-referenced-resource.js";
import type { SimWafStatementScope } from "./sim-waf-statement.js";
import type { SimWafValueTest } from "./sim-waf-field-match.js";
import { readSimWafRegex } from "./sim-waf-regex.js";
import {
  invalidSimWafRule,
  refuseSimWafRuleInput,
} from "./sim-waf-rule-refusals.js";

/**
 * Minimal structural WAFv2 RegexMatchStatement.
 */
export interface SimWafRegexMatchStatementInput {
  readonly RegexString?: string | undefined;
}

/**
 * Minimal structural WAFv2 RegexPatternSetReferenceStatement.
 */
export interface SimWafRegexPatternSetReferenceInput {
  readonly ARN?: string | undefined;
}

/**
 * Build the test a RegexMatchStatement puts each string through.
 */
export function simWafRegexTest(
  statement: SimWafRegexMatchStatementInput,
  ruleName: string,
): SimWafValueTest {
  const pattern = statement.RegexString;

  if (pattern === undefined) {
    invalidSimWafRule(ruleName, "RegexMatchStatement needs a RegexString");
  }

  const reading = readSimWafRegex(pattern);

  switch (reading.outcome) {
    case "compiled": {
      return (value): boolean => reading.expression.test(value);
    }
    case "unsimulated": {
      refuseSimWafRuleInput(
        ruleName,
        `the regular expression construct ${reading.construct}`,
        "it has no equivalent in a JavaScript regular expression",
      );
    }
    // oxlint-disable-next-line no-fallthrough -- refusing never returns
    case "invalid": {
      invalidSimWafRule(
        ruleName,
        `The regular expression ${pattern} is not valid`,
      );
    }
  }
}

/**
 * Build the test a RegexPatternSetReferenceStatement puts each string through.
 *
 * The set is resolved when the rule is written rather than when a request
 * arrives, so an ARN naming nothing is refused by CreateWebACL the way real
 * WAF refuses it. The patterns themselves are read at match time, from the set
 * the reference resolved to, so a rule follows the set it names.
 */
export function simWafRegexPatternSetTest(
  statement: SimWafRegexPatternSetReferenceInput,
  scope: Pick<SimWafStatementScope, "regexPatternSets" | "ruleName" | "scope">,
): SimWafValueTest {
  const { ruleName } = scope;
  const arn = statement.ARN;

  if (arn === undefined) {
    invalidSimWafRule(
      ruleName,
      "RegexPatternSetReferenceStatement needs an ARN",
    );
  }

  const patternSet = requireSimWafReferencedResource({
    store: scope.regexPatternSets,
    arn,
    scope: scope.scope,
    ruleName,
    kindLabel: "regex pattern set",
  });

  return (value): boolean =>
    patternSet.expressions.some((expression) => expression.test(value));
}
