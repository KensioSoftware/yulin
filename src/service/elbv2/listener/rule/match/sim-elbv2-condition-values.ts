import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";

/**
 * The longest condition value real ELB takes.
 *
 * The limit is per value rather than across the list, and it is the same for
 * every field but the request method.
 */
const maximumValueLength = 128;

/**
 * Check the values a condition compares against, refusing a list ELB would not
 * take.
 *
 * The limits are real ELB's rather than any of this simulation's own. A value
 * accepted here and refused by AWS is the divergence worth avoiding: a test
 * passes and the deployment fails.
 */
export function requireSimElbV2ConditionValues(
  values: readonly string[],
  field: string,
  characters?: RegExp,
  maximumLength = maximumValueLength,
): void {
  if (values.length === 0) {
    throw new SimElbV2ValidationError(
      `A '${field}' condition requires at least one value`,
    );
  }

  for (const value of values) {
    if (value.length > maximumLength) {
      throw new SimElbV2ValidationError(
        `A '${field}' condition value is ${String(value.length)} characters, ` +
          `and ELB takes at most ${String(maximumLength)}`,
      );
    }

    if (characters?.test(value) === false) {
      throw new SimElbV2ValidationError(
        `The '${field}' condition value '${value}' contains a character that ` +
          `is not valid`,
      );
    }
  }
}
