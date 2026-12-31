import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2PatternListMatcher } from "./sim-elbv2-condition-matcher.js";
import { readSimElbV2ConditionPatterns } from "./sim-elbv2-condition-patterns.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * What ELB takes in a host name: letters, digits, hyphens, dots and the two
 * wildcards.
 */
const characters = /^[A-Za-z0-9.*?-]*$/u;

/**
 * A `host-header` condition, matched against the host name a request named.
 *
 * The comparison is case insensitive, as host names are. It is still a whole
 * value comparison, so `*.example.com` matches `admin.example.com` and does not
 * match `example.com`: the pattern has a dot before the wildcard's zero
 * characters, and the bare domain has nothing there.
 */
export class SimElbV2HostHeaderMatcher extends SimElbV2PatternListMatcher {
  constructor(input: SimElbV2RuleConditionInput, field: string) {
    super(
      readSimElbV2ConditionPatterns(input, field, {
        config: {
          Values: input.HostHeaderConfig?.Values ?? input.Values,
          RegexValues: input.HostHeaderConfig?.RegexValues,
        },
        caseSensitive: false,
        characters,
      }),
    );
  }

  protected override subject(request: SimElbV2MatchableRequest): string {
    return request.host;
  }
}
