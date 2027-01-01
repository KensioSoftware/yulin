import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2PatternListMatcher } from "./sim-elbv2-condition-matcher.js";
import { readSimElbV2ConditionPatterns } from "./sim-elbv2-condition-patterns.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * What ELB takes in a path pattern: letters, digits, some punctuation and the
 * two wildcards.
 */
const characters = /^[A-Za-z0-9_.$/~"'@:+&*?-]*$/u;

/**
 * A `path-pattern` condition, matched against the path of the request URL.
 *
 * The comparison is case sensitive, unlike every other field's but the request
 * method, and it is against the path alone: a query string is matched by a
 * `query-string` condition. The whole path has to match, so `/api/*` claims
 * `/api/orders` and does not claim `/api`.
 */
export class SimElbV2PathPatternMatcher extends SimElbV2PatternListMatcher {
  constructor(input: SimElbV2RuleConditionInput, field: string) {
    super(
      readSimElbV2ConditionPatterns(input, field, {
        config: {
          Values: input.PathPatternConfig?.Values ?? input.Values,
          RegexValues: input.PathPatternConfig?.RegexValues,
        },
        caseSensitive: true,
        characters,
      }),
    );
  }

  protected override subject(request: SimElbV2MatchableRequest): string {
    return request.path;
  }
}
