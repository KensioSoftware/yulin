import type { JSONValue } from "../../../../util/type-guard/json.js";
import { simIamIpAddressComparison } from "../../../iam/authorize/match/condition/comparison/sim-iam-ip-comparison.js";
import {
  filterPolicyText,
  simSnsFilterPolicyRefusal,
} from "../sim-sns-filter-refusals.js";
import type { SimSnsFilterValue } from "../sim-sns-filter-value.js";
import { SimSnsFilterMatch } from "./sim-sns-filter-match.js";

/**
 * The operator name real SNS gives this match.
 */
export const simSnsCidrOperator = "cidr";

const anyAddress = "0.0.0.0";

/**
 * `{"cidr": "10.0.0.0/24"}`, which matches an IP address in a range.
 *
 * The range is read the way an IAM `IpAddress` condition reads one.
 */
export class SimSnsCidrMatch extends SimSnsFilterMatch {
  private readonly range: string;

  constructor(range: string) {
    super();
    this.range = range;
  }

  /**
   * Read the range a match is written with, refusing text that names none.
   */
  static of(operand: JSONValue): SimSnsCidrMatch {
    const range = filterPolicyText(operand, simSnsCidrOperator);

    // The comparison has no answer for a range it cannot read.
    if (simIamIpAddressComparison(anyAddress, range) === undefined) {
      throw simSnsFilterPolicyRefusal(
        `${simSnsCidrOperator} takes an IP address range, and this one takes ${
          range
        }`,
      );
    }

    return new this(range);
  }

  /**
   * Whether the value is an IP address in the range.
   */
  matchesValue(value: SimSnsFilterValue): boolean {
    return simIamIpAddressComparison(value.text ?? "", this.range) === true;
  }
}
