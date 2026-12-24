import type { JSONValue } from "../../../util/type-guard/json.js";
import { SimSnsExactMatch } from "./match/sim-sns-exact-match.js";
import type { SimSnsFilterMatch } from "./match/sim-sns-filter-match.js";
import { simSnsFilterOperators } from "./sim-sns-filter-operators.js";
import {
  filterPolicyOperator,
  isFilterPolicyObject,
  simSnsFilterPolicyRefusal,
} from "./sim-sns-filter-refusals.js";

/**
 * Read one entry of the list a policy key holds.
 *
 * An object is an operator, and anything else is a value to match exactly.
 */
export function simSnsFilterMatchOf(written: JSONValue): SimSnsFilterMatch {
  if (!isFilterPolicyObject(written)) {
    return SimSnsExactMatch.of(written);
  }

  const { name, operand } = filterPolicyOperator(written);
  const operator = simSnsFilterOperators.get(name);

  if (operator === undefined) {
    throw simSnsFilterPolicyRefusal(`${name} is not a match operator`);
  }

  return operator(operand);
}
