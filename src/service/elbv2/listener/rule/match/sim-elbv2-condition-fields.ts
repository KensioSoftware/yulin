import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import type { SimElbV2ConditionMatcher } from "./sim-elbv2-condition-matcher.js";
import { SimElbV2HostHeaderMatcher } from "./sim-elbv2-host-header-matcher.js";
import { SimElbV2HttpHeaderMatcher } from "./sim-elbv2-http-header-matcher.js";
import { SimElbV2PathPatternMatcher } from "./sim-elbv2-path-pattern-matcher.js";
import { SimElbV2QueryStringMatcher } from "./sim-elbv2-query-string-matcher.js";
import { SimElbV2RequestMethodMatcher } from "./sim-elbv2-request-method-matcher.js";
import { SimElbV2SourceIpMatcher } from "./sim-elbv2-source-ip-matcher.js";

/**
 * Builds what matches a request against a condition, from the condition a rule
 * was written with.
 *
 * Each matcher reads its own field's configuration, so a `host-header`
 * condition carrying only a `PathPatternConfig` has no values and is refused,
 * as it is on real ELB.
 */
type SimElbV2ConditionMatcherClass = new (
  input: SimElbV2RuleConditionInput,
  field: string,
) => SimElbV2ConditionMatcher;

/**
 * The fields a listener rule condition can be written on.
 */
const conditionFields = new Map<string, SimElbV2ConditionMatcherClass>([
  ["host-header", SimElbV2HostHeaderMatcher],
  ["path-pattern", SimElbV2PathPatternMatcher],
  ["http-header", SimElbV2HttpHeaderMatcher],
  ["http-request-method", SimElbV2RequestMethodMatcher],
  ["query-string", SimElbV2QueryStringMatcher],
  ["source-ip", SimElbV2SourceIpMatcher],
]);

/**
 * The fields a rule can carry any number of conditions on. It takes one at
 * most on each of the others.
 */
export const simElbV2RepeatableConditionFields: ReadonlySet<string> = new Set([
  "http-header",
  "query-string",
]);

/**
 * Read a condition into what matches a request against it, or refuse.
 */
export function readSimElbV2ConditionMatcher(
  input: SimElbV2RuleConditionInput,
  field: string,
): SimElbV2ConditionMatcher {
  const Matcher = conditionFields.get(field);

  if (Matcher === undefined) {
    throw new SimElbV2ValidationError(
      `'${field}' is not a listener rule condition field. The fields are ` +
        `${conditionFields.keys().toArray().join(", ")}.`,
    );
  }

  return new Matcher(input, field);
}
