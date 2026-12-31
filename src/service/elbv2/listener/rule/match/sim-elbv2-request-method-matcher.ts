import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import type { SimElbV2ConditionMatcher } from "./sim-elbv2-condition-matcher.js";
import { requireSimElbV2ConditionValues } from "./sim-elbv2-condition-values.js";
import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * What ELB takes as a request method, which leaves room for a custom one.
 */
const characters = /^[A-Z_-]+$/u;

/**
 * The longest request method ELB takes.
 */
const maximumLength = 40;

/**
 * An `http-request-method` condition, matched against the method exactly as it
 * is written, with no wildcards.
 */
export class SimElbV2RequestMethodMatcher implements SimElbV2ConditionMatcher {
  public readonly evaluations: number;
  public readonly wildcards = 0;

  private readonly methods: ReadonlySet<string>;

  constructor(input: SimElbV2RuleConditionInput, field: string) {
    const values = input.HttpRequestMethodConfig?.Values ?? [];

    requireSimElbV2ConditionValues(values, field, characters, maximumLength);

    this.evaluations = values.length;
    this.methods = new Set(values);
  }

  matches(request: SimElbV2MatchableRequest): boolean {
    return this.methods.has(request.method);
  }
}
