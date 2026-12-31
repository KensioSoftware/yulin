import { isIP } from "node:net";

import type { SimWafMatcher } from "./sim-waf-field-match.js";
import {
  simWafRateAggregation,
  simWafRateLimit,
  simWafRateWindowMilliseconds,
} from "./sim-waf-rate-based-input.js";
import type { SimWafRateBasedStatementInput } from "./sim-waf-rate-based.type.js";
import { SimWafRateCounter } from "./sim-waf-rate-counter.js";
import {
  compileSimWafStatement,
  type SimWafStatementScope,
} from "./sim-waf-statement.js";

/**
 * A compiled rate limit.
 */
export interface SimWafRateLimit {
  readonly matches: SimWafMatcher;

  /**
   * The client addresses over the limit now. A rule counting by anything but
   * an address has none to report.
   */
  readonly limitedAddresses: (() => readonly string[]) | undefined;
}

/** The two keys that are a client address and nothing else. */
const addressKeyTypes = new Set(["IP", "FORWARDED_IP"]);

/**
 * Compile a rule that limits how many requests one client may make.
 *
 * The statement counts the requests it sees against the aggregation instances
 * their keys select, and claims a request once one of those counts over the
 * evaluation window has gone past `Limit`. The rule's own action then applies. A blocking
 * rule blocks, and a counting rule records the match and lets the next rule
 * have a look.
 *
 * A scope-down statement decides which requests the rule sees at all. One it
 * leaves alone is neither counted nor limited. That is what keeps a rate limit
 * on `/signup` off the rest of a site.
 *
 * Counting is against the simulated clock. A test that has sent enough
 * requests to trip the rule is served again once time has moved past the
 * window.
 */
export function compileSimWafRateBasedStatement(
  statement: SimWafRateBasedStatementInput,
  scope: SimWafStatementScope,
): SimWafRateLimit {
  const { ruleName } = scope;

  const limit = simWafRateLimit(statement, ruleName);
  const keysOf = simWafRateAggregation(statement, scope);
  const counter = new SimWafRateCounter({
    clock: scope.clock,
    windowMilliseconds: simWafRateWindowMilliseconds(statement, ruleName),
  });
  const scopeDown =
    statement.ScopeDownStatement === undefined
      ? undefined
      : compileSimWafStatement(statement.ScopeDownStatement, scope);

  return {
    matches: (request): boolean => {
      if (scopeDown !== undefined && !scopeDown(request)) {
        return false;
      }

      // Every instance counts the request, including those after one that is
      // already over.
      const counts = keysOf(request).map((key) => counter.count(key));

      return counts.some((count) => count > limit);
    },
    limitedAddresses: addressKeyTypes.has(statement.AggregateKeyType ?? "")
      ? (): readonly string[] =>
          counter.keysOver(limit).filter((key) => isIP(key) !== 0)
      : undefined,
  };
}
