import { BlockList, isIP } from "node:net";

import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import type { SimElbV2ConditionMatcher } from "./sim-elbv2-condition-matcher.js";
import { requireSimElbV2ConditionValues } from "./sim-elbv2-condition-values.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * An address, a slash and a prefix length.
 */
const cidrNotation = /^(?<address>[^/]+)\/(?<prefix>\d{1,3})$/u;

/**
 * The one range ELB refuses a source IP condition on.
 */
const refusedRange = "255.255.255.255/32";

/**
 * Whether an address is the version a `BlockList` is asked about it as.
 */
function family(address: string): "ipv4" | "ipv6" {
  return isIP(address) === 4 ? "ipv4" : "ipv6";
}

/**
 * Read one CIDR range into a list of them, or refuse it.
 */
function addRange(ranges: BlockList, range: string): void {
  const { address = "", prefix = "" } = cidrNotation.exec(range)?.groups ?? {};
  const longestPrefix = isIP(address) === 4 ? 32 : 128;

  if (
    range === refusedRange ||
    isIP(address) === 0 ||
    Number(prefix) > longestPrefix
  ) {
    throw new SimElbV2ValidationError(
      `The 'source-ip' condition value '${range}' is not an IPv4 or IPv6 ` +
        `range in CIDR format that ELB takes`,
    );
  }

  ranges.addSubnet(address, Number(prefix), family(address));
}

/**
 * A `source-ip` condition, matched against the address the request came from.
 *
 * That is the address of whatever connected to the load balancer. An
 * `X-Forwarded-For` header plays no part, as it plays none on real ELB.
 */
export class SimElbV2SourceIpMatcher implements SimElbV2ConditionMatcher {
  public readonly evaluations: number;
  public readonly wildcards = 0;

  private readonly ranges = new BlockList();

  constructor(input: SimElbV2RuleConditionInput, field: string) {
    const values = input.SourceIpConfig?.Values ?? [];

    requireSimElbV2ConditionValues(values, field);

    for (const value of values) {
      addRange(this.ranges, value);
    }

    this.evaluations = values.length;
  }

  matches(request: SimElbV2MatchableRequest): boolean {
    return this.ranges.check(request.sourceIp, family(request.sourceIp));
  }
}
