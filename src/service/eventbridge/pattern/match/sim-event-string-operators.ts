import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  eventPatternPrefixOperator,
  eventPatternSuffixOperator,
  SimEventAffixMatch,
} from "./sim-event-affix-match.js";
import {
  eventPatternIgnoreCaseOperator,
  SimEventIgnoreCaseMatch,
} from "./sim-event-ignore-case-match.js";
import type { SimEventPatternMatch } from "./sim-event-pattern-match.js";
import {
  eventPatternWildcardOperator,
  SimEventWildcardMatch,
} from "./sim-event-wildcard-match.js";

/**
 * How each operator reads the operand it was written with.
 */
export type SimEventPatternOperatorReader = (
  operand: JSONValue,
) => SimEventPatternMatch;

/**
 * The operators that match on the shape of a string.
 *
 * A condition can be written with one of these directly, and `anything-but`
 * can nest one to exclude what it matches.
 */
export const eventPatternStringOperators: ReadonlyMap<
  string,
  SimEventPatternOperatorReader
> = new Map<string, SimEventPatternOperatorReader>([
  [
    eventPatternPrefixOperator,
    (operand): SimEventPatternMatch => SimEventAffixMatch.prefix(operand),
  ],
  [
    eventPatternSuffixOperator,
    (operand): SimEventPatternMatch => SimEventAffixMatch.suffix(operand),
  ],
  [
    eventPatternIgnoreCaseOperator,
    (operand): SimEventPatternMatch => SimEventIgnoreCaseMatch.of(operand),
  ],
  [
    eventPatternWildcardOperator,
    (operand): SimEventPatternMatch => SimEventWildcardMatch.of(operand),
  ],
]);
