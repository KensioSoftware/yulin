import type { JSONValue } from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import {
  eventPatternRefusal,
  patternString,
} from "../sim-event-pattern-refusals.js";
import { SimEventExactMatch } from "./sim-event-exact-match.js";
import { SimEventPatternMatch } from "./sim-event-pattern-match.js";
import { eventPatternStringOperators } from "./sim-event-string-operators.js";

/**
 * The operator name real EventBridge gives this match.
 */
export const eventPatternAnythingButOperator = "anything-but";

/**
 * Read a single value, or a list of them, as the list it means.
 */
function membersOf(operand: JSONValue, operator: string): readonly JSONValue[] {
  const members = Array.isArray(operand) ? operand : [operand];

  if (members.length === 0) {
    throw eventPatternRefusal(
      `${operator} match takes at least one value to exclude, and this one ` +
        `takes none`,
    );
  }

  return members;
}

/**
 * Read `{"prefix": "init"}` or `{"prefix": ["init", "stop"]}`, written inside
 * an `anything-but`.
 */
function nestedMatches(
  operand: Record<string, JSONValue>,
): readonly SimEventPatternMatch[] {
  const written = Object.entries(operand);
  const [name = "", excluded = null] = written[0] ?? [];
  const read = eventPatternStringOperators.get(name);

  if (read === undefined || written.length !== 1) {
    throw eventPatternRefusal(
      `${eventPatternAnythingButOperator} match takes one nested operator ` +
        `out of ${eventPatternStringOperators.keys().toArray().join(", ")}, and this one ` +
        `takes ${JSON.stringify(operand)}`,
    );
  }

  const operator = `${eventPatternAnythingButOperator} with ${name}`;

  return membersOf(excluded, operator).map((member) =>
    read(patternString(member, operator)),
  );
}

/**
 * Read `"stopped"` or `["stopped", "failed"]`.
 *
 * The values are strings or numbers, and a list holds one or the other.
 */
function exactMatches(operand: JSONValue): readonly SimEventPatternMatch[] {
  const members = membersOf(operand, eventPatternAnythingButOperator);
  const kinds = new Set(members.map((member) => typeof member));

  return members.map((member) => {
    if (typeof member !== "string" && typeof member !== "number") {
      throw eventPatternRefusal(
        `${eventPatternAnythingButOperator} match excludes strings or ` +
          `numbers, and this one excludes ${JSON.stringify(member)}`,
      );
    }

    if (kinds.size > 1) {
      throw eventPatternRefusal(
        `${eventPatternAnythingButOperator} match excludes a list of strings ` +
          `or a list of numbers, and this one mixes them`,
      );
    }

    return new SimEventExactMatch(member);
  });
}

/**
 * `{"anything-but": "initializing"}`, the same with a list of values, and
 * `{"anything-but": {"prefix": "init"}}` with a nested operator.
 *
 * The values are compared exactly, as they are for a plain value written in a
 * pattern. Excluding the string `"5"` does not exclude the number `5`.
 *
 * A field the event does not have is not matched by this. Real EventBridge
 * treats anything-but as a condition on a value, and a missing field has none.
 */
export class SimEventAnythingButMatch extends SimEventPatternMatch {
  private readonly excluded: readonly SimEventPatternMatch[];

  private constructor(excluded: readonly SimEventPatternMatch[]) {
    super();
    this.excluded = excluded;
  }

  /**
   * Read an anything-but condition.
   */
  static of(operand: JSONValue): SimEventAnythingButMatch {
    return new this(
      isRecord(operand) ? nestedMatches(operand) : exactMatches(operand),
    );
  }

  /**
   * Whether a value the event carries is none of the excluded ones.
   */
  matchesValue(value: unknown): boolean {
    return this.excluded.every((excluded) => !excluded.matchesValue(value));
  }
}
