import type { SimWafScope } from "../scope/sim-waf-scope.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimWafRegexPatternSet } from "../regex-pattern-set/sim-waf-regex-pattern-set.js";
import type { SimWafResourceStore } from "../resource/sim-waf-resource-store.js";
import type { SimWafClientOrigins } from "../address/sim-waf-client-origins.js";
import type { SimWafIpSet } from "../ip-set/sim-waf-ip-set.js";
import {
  compileSimWafAsnMatch,
  compileSimWafGeoMatch,
  compileSimWafIpSetMatch,
} from "./address/sim-waf-address-statements.js";
import { simWafByteMatchTest } from "./sim-waf-byte-match.js";
import {
  compileSimWafFieldMatcher,
  type SimWafMatcher,
} from "./sim-waf-field-match.js";
import {
  simWafRegexPatternSetTest,
  simWafRegexTest,
} from "./sim-waf-regex-match.js";
import { compileSimWafLabelMatch } from "./sim-waf-label-match.js";
import { compileSimWafLogicalStatement } from "./sim-waf-logical-statement.js";
import { simWafRateBasedIsWholeStatement } from "./sim-waf-rate-based-input.js";
import { invalidSimWafRule } from "./sim-waf-rule-refusals.js";
import { simWafSizeTest } from "./sim-waf-size-constraint.js";
import type {
  SimWafFieldStatementInput,
  SimWafStatementInput,
} from "./sim-waf-statement.type.js";
import { refuseUnsimulatedSimWafStatement } from "./sim-waf-unsimulated-statement.js";

/**
 * What a statement needs from the rest of the simulation to be compiled.
 */
export interface SimWafStatementScope {
  /** The scope of the web ACL or rule group the statement is in. */
  readonly scope: SimWafScope;

  readonly regexPatternSets: SimWafResourceStore<SimWafRegexPatternSet>;
  readonly ipSets: SimWafResourceStore<SimWafIpSet>;

  /** Where a client address is, for a rule on its country or network. */
  readonly clientOrigins: SimWafClientOrigins;

  /**
   * The prefix of the labels the rule's own web ACL or rule group adds, which
   * a label match naming none is read against.
   */
  readonly labelNamespace: string;

  readonly ruleName: string;

  /**
   * The simulation's sense of time, which a rate-based statement counts
   * against.
   */
  readonly clock: SimClock;
}

/**
 * Turn one statement into the matcher a rule evaluates a request with.
 *
 * Compiling happens when the web ACL is written rather than when a request
 * arrives, which is where a statement kind Yulin cannot evaluate is found and
 * its rule held unevaluated. It also means a rule does no parsing per request:
 * what a request meets is a closure over what the rule already worked out.
 */
export function compileSimWafStatement(
  statement: SimWafStatementInput | undefined,
  scope: SimWafStatementScope,
): SimWafMatcher {
  const { ruleName } = scope;

  if (statement === undefined) {
    invalidSimWafRule(ruleName, "A rule needs a Statement");
  }

  refuseUnsimulatedSimWafStatement(statement, ruleName);

  if (simWafNamesRuleGroup(statement)) {
    // A rule group statement is the whole of a rule's statement on real WAFv2
    // as well, so one nested inside another statement is refused rather than
    // evaluated somewhere it could not carry its own actions.
    invalidSimWafRule(
      ruleName,
      "A rule group statement is the whole of a rule's statement, and " +
        "cannot be joined to or nested inside another one",
    );
  }

  if (statement.RateBasedStatement !== undefined) {
    invalidSimWafRule(ruleName, simWafRateBasedIsWholeStatement);
  }

  if (statement.LabelMatchStatement !== undefined) {
    return compileSimWafLabelMatch(
      statement.LabelMatchStatement,
      ruleName,
      scope.labelNamespace,
    );
  }

  return (
    compileFieldStatement(statement, scope) ??
    compileAddressStatement(statement, scope) ??
    compileSimWafLogicalStatement(statement, scope)
  );
}

/**
 * Whether a statement names a rule group, of AWS's or the reader's own.
 */
export function simWafNamesRuleGroup(statement: SimWafStatementInput): boolean {
  return (
    statement.ManagedRuleGroupStatement !== undefined ||
    statement.RuleGroupReferenceStatement !== undefined
  );
}

/**
 * The statements that decide by the client address.
 */
function compileAddressStatement(
  statement: SimWafStatementInput,
  scope: SimWafStatementScope,
): SimWafMatcher | undefined {
  const { ruleName, clientOrigins } = scope;

  if (statement.IPSetReferenceStatement !== undefined) {
    return compileSimWafIpSetMatch(statement.IPSetReferenceStatement, scope);
  }

  if (statement.GeoMatchStatement !== undefined) {
    return compileSimWafGeoMatch(
      statement.GeoMatchStatement,
      ruleName,
      clientOrigins,
    );
  }

  return statement.AsnMatchStatement === undefined
    ? undefined
    : compileSimWafAsnMatch(
        statement.AsnMatchStatement,
        ruleName,
        clientOrigins,
      );
}

function compileFieldStatement(
  statement: SimWafStatementInput,
  scope: SimWafStatementScope,
): SimWafMatcher | undefined {
  const { ruleName } = scope;

  if (statement.ByteMatchStatement !== undefined) {
    const byteMatch = statement.ByteMatchStatement;

    return fieldMatcher(
      byteMatch,
      ruleName,
      simWafByteMatchTest(byteMatch, ruleName),
    );
  }

  if (statement.RegexMatchStatement !== undefined) {
    const regexMatch = statement.RegexMatchStatement;

    return fieldMatcher(
      regexMatch,
      ruleName,
      simWafRegexTest(regexMatch, ruleName),
    );
  }

  if (statement.RegexPatternSetReferenceStatement !== undefined) {
    const reference = statement.RegexPatternSetReferenceStatement;

    return fieldMatcher(
      reference,
      ruleName,
      simWafRegexPatternSetTest(reference, scope),
    );
  }

  if (statement.SizeConstraintStatement !== undefined) {
    const size = statement.SizeConstraintStatement;

    return fieldMatcher(size, ruleName, simWafSizeTest(size, ruleName));
  }

  return undefined;
}

function fieldMatcher(
  statement: SimWafFieldStatementInput,
  ruleName: string,
  test: (value: string) => boolean,
): SimWafMatcher {
  return compileSimWafFieldMatcher({
    field: statement.FieldToMatch,
    transformations: statement.TextTransformations,
    preParse: statement.PreParseTextTransformations,
    ruleName,
    test,
  });
}
