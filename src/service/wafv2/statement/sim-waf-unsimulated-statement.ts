import { refuseSimWafRuleInput } from "./sim-waf-rule-refusals.js";
import type { SimWafStatementInput } from "./sim-waf-statement.type.js";

const undocumentedDetection =
  "AWS does not document the detection it runs, so a simulation of it would " +
  "agree with real WAF by coincidence or not at all";

/**
 * The statement kinds real WAFv2 evaluates and this simulation does not, and
 * why a rule using one is held unevaluated.
 */
const refusedStatements = new Map<string, string>([
  ["SqliMatchStatement", undocumentedDetection],
  ["XssMatchStatement", undocumentedDetection],
]);

/**
 * Refuse a statement kind this simulation cannot evaluate.
 */
export function refuseUnsimulatedSimWafStatement(
  statement: SimWafStatementInput,
  ruleName: string,
): void {
  for (const [kind, value] of Object.entries(statement)) {
    const reason = refusedStatements.get(kind);

    if (reason !== undefined && value !== undefined) {
      refuseSimWafRuleInput(ruleName, `the statement kind ${kind}`, reason);
    }
  }
}
