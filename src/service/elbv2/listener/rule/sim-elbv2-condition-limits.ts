import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import { simElbV2RepeatableConditionFields } from "./match/sim-elbv2-condition-fields.js";

/**
 * How many values real ELB lets the conditions of one rule compare against,
 * counted across all of them.
 */
const maximumEvaluations = 5;

/**
 * How many of those values one condition can hold.
 */
const maximumConditionEvaluations = 3;

/**
 * How many wildcard characters real ELB lets one rule hold.
 *
 * The ELB quotas page says six and the page on condition types says five. The
 * larger is used, so a rule is refused here only where both pages refuse it.
 */
const maximumWildcards = 6;

/**
 * What counts towards the limits on one condition.
 */
interface SimElbV2CountedCondition {
  readonly field: string;
  readonly evaluations: number;
  readonly wildcards: number;
}

/**
 * Refuse a second condition on a field a rule takes one condition on.
 */
function requireOnePerField(
  conditions: readonly SimElbV2CountedCondition[],
): void {
  const fields = conditions
    .map((condition) => condition.field)
    .filter((field) => !simElbV2RepeatableConditionFields.has(field));
  const repeated = fields.find(
    (field, index) => fields.indexOf(field) !== index,
  );

  if (repeated !== undefined) {
    throw new SimElbV2ValidationError(
      `A rule can only have one '${repeated}' condition`,
    );
  }
}

/**
 * Refuse a condition holding more values than ELB takes on one.
 */
function requireConditionValues(
  conditions: readonly SimElbV2CountedCondition[],
): void {
  const over = conditions.find(
    (condition) => condition.evaluations > maximumConditionEvaluations,
  );

  if (over !== undefined) {
    throw new SimElbV2ValidationError(
      `The '${over.field}' condition has ${String(over.evaluations)} values, ` +
        `and a condition can only have ${String(maximumConditionEvaluations)}`,
    );
  }
}

/**
 * Hold the conditions of one rule to the limits real ELB puts on them.
 */
export function requireSimElbV2ConditionLimits(
  conditions: readonly SimElbV2CountedCondition[],
): void {
  requireOnePerField(conditions);
  requireConditionValues(conditions);

  const evaluations = conditions.reduce(
    (total, condition) => total + condition.evaluations,
    0,
  );

  if (evaluations > maximumEvaluations) {
    throw new SimElbV2ValidationError(
      `A rule can only have ${String(maximumEvaluations)} condition values, ` +
        `and this one has ${String(evaluations)}`,
    );
  }

  const wildcards = conditions.reduce(
    (total, condition) => total + condition.wildcards,
    0,
  );

  if (wildcards > maximumWildcards) {
    throw new SimElbV2ValidationError(
      `A rule can only have ${String(maximumWildcards)} condition wildcards, ` +
        `and this one has ${String(wildcards)}`,
    );
  }
}
