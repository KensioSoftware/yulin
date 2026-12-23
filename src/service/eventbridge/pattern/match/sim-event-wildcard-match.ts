import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  eventPatternRefusal,
  patternString,
} from "../sim-event-pattern-refusals.js";
import { SimEventPatternMatch } from "./sim-event-pattern-match.js";

/**
 * The operator name real EventBridge gives this match.
 */
export const eventPatternWildcardOperator = "wildcard";

/**
 * One piece of a written wildcard: an escape, a run of asterisks, or a run of
 * literal text.
 */
const wildcardPiece = /\\[\s\S]?|\*+|[^\\*]+/gu;

/**
 * The two escapes a wildcard can be written with.
 */
const escapes = new Set([String.raw`\*`, String.raw`\\`]);

/**
 * The literal character an escape stands for.
 */
function escapedCharacter(escape: string): string {
  if (!escapes.has(escape)) {
    throw eventPatternRefusal(
      `${eventPatternWildcardOperator} match has the invalid escape ` +
        `${escape}, and only an asterisk and a backslash can be escaped`,
    );
  }

  return escape.slice(1);
}

/**
 * Read a wildcard as the literal text between its asterisks.
 *
 * `orders.*.eu` is `["orders.", ".eu"]`, and a wildcard with no asterisk is a
 * list of one.
 */
function literalsIn(written: string): readonly string[] {
  const literals: string[] = [];
  const pieces = written.match(wildcardPiece) ?? [];
  let literal = "";

  for (const piece of pieces) {
    if (piece.startsWith("*")) {
      if (piece.length > 1) {
        throw eventPatternRefusal(
          `${eventPatternWildcardOperator} match has consecutive wildcard ` +
            `characters in ${JSON.stringify(written)}`,
        );
      }

      literals.push(literal);
      literal = "";
    } else {
      literal += piece.startsWith("\\") ? escapedCharacter(piece) : piece;
    }
  }

  return [...literals, literal];
}

/**
 * `{"wildcard": "dir/*.png"}`, where an asterisk stands for any run of
 * characters, an empty run included.
 *
 * Each literal is looked for once, from where the one before it ended. The
 * comparison never backtracks, and a wildcard with many asterisks stays cheap.
 */
export class SimEventWildcardMatch extends SimEventPatternMatch {
  private readonly literals: readonly string[];

  private constructor(literals: readonly string[]) {
    super();
    this.literals = literals;
  }

  /**
   * Read a `wildcard` condition.
   */
  static of(operand: JSONValue): SimEventWildcardMatch {
    return new this(
      literalsIn(patternString(operand, eventPatternWildcardOperator)),
    );
  }

  /**
   * Whether a value the event carries is a string with this shape.
   */
  matchesValue(value: unknown): boolean {
    if (typeof value !== "string") {
      return false;
    }

    const [start = "", ...rest] = this.literals;
    const end = rest.pop();

    if (end === undefined) {
      return value === start;
    }

    if (!value.startsWith(start)) {
      return false;
    }

    let from = start.length;

    for (const literal of rest) {
      const found = value.indexOf(literal, from);

      if (found === -1) {
        return false;
      }

      from = found + literal.length;
    }

    return value.length - end.length >= from && value.endsWith(end);
  }
}
