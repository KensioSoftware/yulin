import type {
  SimElbV2ConditionValues,
  SimElbV2RuleConditionInput,
} from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import type { SimElbV2ConditionPattern } from "./sim-elbv2-condition-matcher.js";
import { requireSimElbV2ConditionValues } from "./sim-elbv2-condition-values.js";
import { SimElbV2RegexPattern } from "./sim-elbv2-regex-pattern.js";
import { SimElbV2WildcardPattern } from "./sim-elbv2-wildcard-pattern.js";

/**
 * How one field's values are compared.
 */
interface SimElbV2PatternRules {
  /** The configuration the field keeps its values in. */
  readonly config: SimElbV2ConditionValues | undefined;
  readonly caseSensitive: boolean;
  /** What a value may be made of, for a field ELB limits the characters of. */
  readonly characters?: RegExp;
}

/**
 * Read the values of a condition that takes wildcards or regular expressions.
 *
 * ELB takes either kind and not both, since a condition is matched one way.
 */
export function readSimElbV2ConditionPatterns(
  input: SimElbV2RuleConditionInput,
  field: string,
  rules: SimElbV2PatternRules,
): readonly SimElbV2ConditionPattern[] {
  const { config, caseSensitive } = rules;
  const regexValues = config?.RegexValues ?? input.RegexValues ?? [];
  const values = config?.Values ?? [];

  if (regexValues.length === 0) {
    requireSimElbV2ConditionValues(values, field, rules.characters);

    return values.map((value) =>
      caseSensitive
        ? SimElbV2WildcardPattern.caseSensitive(value)
        : SimElbV2WildcardPattern.caseInsensitive(value),
    );
  }

  if (values.length > 0) {
    throw new SimElbV2ValidationError(
      `A '${field}' condition takes Values or RegexValues, and this one ` +
        `carries both`,
    );
  }

  return regexValues.map(
    (value) => new SimElbV2RegexPattern(value, field, caseSensitive ? "" : "i"),
  );
}
