import type {
  SimElbV2QueryStringKeyValuePair,
  SimElbV2RuleConditionInput,
} from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import type { SimElbV2ConditionMatcher } from "./sim-elbv2-condition-matcher.js";
import { requireSimElbV2ConditionValues } from "./sim-elbv2-condition-values.js";
import type { SimElbV2QueryParameter } from "../../../request/sim-elbv2-query-parameters.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";
import { SimElbV2WildcardPattern } from "./sim-elbv2-wildcard-pattern.js";

/**
 * One key and value a `query-string` condition looks for.
 *
 * A pair with no key matches its value under any key.
 */
class SimElbV2QueryPairPattern {
  public readonly wildcards: number;

  private readonly key: SimElbV2WildcardPattern | undefined;
  private readonly value: SimElbV2WildcardPattern;

  constructor(pair: SimElbV2QueryStringKeyValuePair, field: string) {
    const { Key: key, Value: value } = pair;

    if (value === undefined) {
      throw new SimElbV2ValidationError(
        `A '${field}' condition value requires a Value`,
      );
    }

    requireSimElbV2ConditionValues([key ?? "", value], field);

    this.key =
      key === undefined || key === ""
        ? undefined
        : SimElbV2WildcardPattern.escapable(key);
    this.value = SimElbV2WildcardPattern.escapable(value);
    this.wildcards = (this.key?.wildcards ?? 0) + this.value.wildcards;
  }

  matches(parameter: SimElbV2QueryParameter): boolean {
    return (
      this.value.matches(parameter.value) &&
      (this.key?.matches(parameter.key) ?? true)
    );
  }
}

/**
 * A `query-string` condition, matched against each parameter of the query
 * string in turn.
 *
 * A repeated key is a parameter each time it appears, so any of its values can
 * match.
 */
export class SimElbV2QueryStringMatcher implements SimElbV2ConditionMatcher {
  public readonly evaluations: number;
  public readonly wildcards: number;

  private readonly pairs: readonly SimElbV2QueryPairPattern[];

  constructor(input: SimElbV2RuleConditionInput, field: string) {
    const values = input.QueryStringConfig?.Values ?? [];

    if (values.length === 0) {
      throw new SimElbV2ValidationError(
        `A '${field}' condition requires at least one value`,
      );
    }

    this.pairs = values.map(
      (pair) => new SimElbV2QueryPairPattern(pair, field),
    );
    this.evaluations = this.pairs.length;
    this.wildcards = this.pairs.reduce(
      (total, pair) => total + pair.wildcards,
      0,
    );
  }

  matches(request: SimElbV2MatchableRequest): boolean {
    return request.query.some((parameter) =>
      this.pairs.some((pair) => pair.matches(parameter)),
    );
  }
}
