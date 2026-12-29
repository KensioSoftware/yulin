import { isRecord } from "../../../util/type-guard/record.js";
import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimEventPatternMatch } from "./match/sim-event-pattern-match.js";
import { SimEventExactMatch } from "./match/sim-event-exact-match.js";
import { SimEventPatternExpansion } from "./sim-event-pattern-expansion.js";
import { eventPatternRefusal } from "./sim-event-pattern-refusals.js";
import { readPatternCondition } from "./sim-event-pattern-operators.js";

/**
 * Read one entry of a pattern's condition list.
 *
 * A plain value is an exact comparison, and an object is a condition written
 * with an operator. A list inside the list is neither.
 */
function readCondition(written: JSONValue): SimEventPatternMatch {
  if (isRecord(written)) {
    return readPatternCondition(written);
  }

  if (Array.isArray(written)) {
    throw eventPatternRefusal(
      "a match condition is a value or an operator object, and this one is a " +
        "list",
    );
  }

  return new SimEventExactMatch(written);
}

/**
 * The conditions a pattern puts on one field.
 *
 * A field is written as a list, and it matches when any one of the conditions
 * does, which is how a pattern says "or". Two fields in the same object both
 * have to match, which is how it says "and".
 */
export class SimEventPatternField {
  private readonly conditions: readonly SimEventPatternMatch[];

  private constructor(conditions: readonly SimEventPatternMatch[]) {
    this.conditions = conditions;
  }

  /**
   * Read the condition list written for one field.
   */
  static of(written: readonly JSONValue[], key: string): SimEventPatternField {
    if (written.length === 0) {
      throw eventPatternRefusal(
        `${key} is written with an empty list, and a field takes at least ` +
          `one match condition`,
      );
    }

    return new this(written.map(readCondition));
  }

  /**
   * Whether one condition holds for a value the event carries.
   *
   * An empty list is the one list that arrives here, since any other is read
   * member by member. The field exists, and there is no value to compare.
   */
  private static holds(
    condition: SimEventPatternMatch,
    value: unknown,
  ): boolean {
    if (!condition.isAboutPresence && Array.isArray(value)) {
      return false;
    }

    return condition.matchesValue(value);
  }

  /**
   * The one way to satisfy this field, at the path it is written at.
   */
  expansion(path: string): SimEventPatternExpansion {
    return SimEventPatternExpansion.ofPath({ path, field: this });
  }

  /**
   * Whether one value an event carries for this field satisfies any condition.
   */
  matches(value: unknown): boolean {
    return this.conditions.some((condition) =>
      SimEventPatternField.holds(condition, value),
    );
  }

  /**
   * Whether any condition holds for a field the event does not have.
   */
  matchesAbsent(): boolean {
    return this.conditions.some((condition) => condition.matchesAbsent());
  }
}
