import type { JSONValue } from "../../../../util/type-guard/json.js";
import type { SimSnsFilterMatch } from "./sim-sns-filter-match.js";
import {
  SimSnsEqualsIgnoreCaseMatch,
  simSnsEqualsIgnoreCaseOperator,
} from "./sim-sns-equals-ignore-case-match.js";
import {
  SimSnsPrefixMatch,
  simSnsPrefixOperator,
} from "./sim-sns-prefix-match.js";
import {
  SimSnsSuffixMatch,
  simSnsSuffixOperator,
} from "./sim-sns-suffix-match.js";
import {
  SimSnsWildcardMatch,
  simSnsWildcardOperator,
} from "./sim-sns-wildcard-match.js";

/**
 * The operators real SNS lets a policy write inside `anything-but`.
 *
 * These are the string matches, which is what excluding by shape rather than by
 * value needs. `numeric` and `exists` are not among them, and neither is a
 * second `anything-but`.
 */
export const simSnsExcludableMatches = new Map<
  string,
  (operand: JSONValue) => SimSnsFilterMatch
>([
  [
    simSnsPrefixOperator,
    (operand): SimSnsFilterMatch => SimSnsPrefixMatch.of(operand),
  ],
  [
    simSnsSuffixOperator,
    (operand): SimSnsFilterMatch => SimSnsSuffixMatch.of(operand),
  ],
  [
    simSnsEqualsIgnoreCaseOperator,
    (operand): SimSnsFilterMatch => SimSnsEqualsIgnoreCaseMatch.of(operand),
  ],
  [
    simSnsWildcardOperator,
    (operand): SimSnsFilterMatch => SimSnsWildcardMatch.of(operand),
  ],
]);
