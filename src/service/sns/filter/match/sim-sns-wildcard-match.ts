import type { JSONValue } from "../../../../util/type-guard/json.js";
import { filterPolicyText } from "../sim-sns-filter-refusals.js";
import type { SimSnsFilterValue } from "../sim-sns-filter-value.js";
import { SimSnsFilterMatch } from "./sim-sns-filter-match.js";

/**
 * The operator name real SNS gives this match.
 */
export const simSnsWildcardOperator = "wildcard";

/**
 * `{"wildcard": "*ball"}`, where each `*` stands for any run of characters.
 */
export class SimSnsWildcardMatch extends SimSnsFilterMatch {
  private readonly pieces: readonly string[];

  constructor(pattern: string) {
    super();
    this.pieces = pattern.split("*");
  }

  /**
   * Read the pattern a wildcard match is written with.
   */
  static of(operand: JSONValue): SimSnsWildcardMatch {
    return new this(filterPolicyText(operand, simSnsWildcardOperator));
  }

  /**
   * Whether the pieces between the wildcards appear in the value in order,
   * with the first at its start and the last at its end.
   */
  matchesValue(value: SimSnsFilterValue): boolean {
    const { text } = value;
    const [first = "", ...rest] = this.pieces;
    const last = rest.pop();

    if (text === undefined || last === undefined) {
      return text === first;
    }

    if (!text.startsWith(first)) {
      return false;
    }

    let remaining = text.slice(first.length);

    for (const piece of rest) {
      const found = remaining.indexOf(piece);

      if (found === -1) {
        return false;
      }

      remaining = remaining.slice(found + piece.length);
    }

    return remaining.endsWith(last);
  }
}
