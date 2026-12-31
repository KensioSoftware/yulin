import type { SimElbV2ConditionPattern } from "./sim-elbv2-condition-matcher.js";

/**
 * The regular expression characters an ELB pattern holds as literals.
 *
 * `*` and `?` are absent on purpose: those are the two characters an ELB
 * pattern uses as wildcards.
 */
const regExpMetaCharacters = /[.+^${}()|[\]\\]/u;

/**
 * One character of a pattern, or one escaped wildcard.
 */
const pattern = /[^]/gu;
const escapablePattern = /\\[*?]|[^]/gu;

/**
 * What the two wildcards are in a regular expression.
 */
const wildcards = new Map([
  ["*", ".*"],
  ["?", "."],
]);

/**
 * One character of a pattern as a regular expression has it.
 */
function expressionFor(token: string): string {
  const wildcard = wildcards.get(token);

  if (wildcard !== undefined) {
    return wildcard;
  }

  // An escaped wildcard is already the literal a regular expression reads.
  return regExpMetaCharacters.test(token) && token.length === 1
    ? `\\${token}`
    : token;
}

/**
 * One condition value, compiled so a request can be compared against it.
 *
 * Real ELB supports two wildcards, `*` for zero or more characters and `?` for
 * exactly one, and compares them against the whole of a value rather than
 * against part of it. That whole-value comparison is the part that surprises
 * people: `/api/*` does not match `/api`, because the pattern has a literal
 * slash the path does not, and `*.example.com` does not match `example.com` for
 * the same reason.
 */
export class SimElbV2WildcardPattern implements SimElbV2ConditionPattern {
  public readonly wildcards: number;

  private readonly expression: RegExp;

  private constructor(tokens: readonly string[], flags: string) {
    this.wildcards = tokens.filter((token) => wildcards.has(token)).length;

    /*
     * Anchored at both ends, because ELB compares a pattern against the whole
     * value rather than looking for it inside one.
     *
     * The pattern is not read as an expression: every character with a meaning
     * of its own is escaped, and only the two ELB wildcards become syntax. A
     * pattern is written by whoever wrote the rule and is never carried on a
     * request, and ELB's limits on its length and on a rule's wildcards bound
     * what a long near miss can cost.
     */
    // oxlint-disable-next-line security/detect-non-literal-regexp
    this.expression = new RegExp(
      `^${tokens.map((token) => expressionFor(token)).join("")}$`,
      flags,
    );
  }

  /**
   * Compile a pattern compared exactly as it is written, which is how real ELB
   * compares a path pattern.
   */
  static caseSensitive(value: string): SimElbV2WildcardPattern {
    return new SimElbV2WildcardPattern(value.match(pattern) ?? [], "u");
  }

  /**
   * Compile a pattern compared without regard to case, which is how real ELB
   * compares a host name and a header.
   */
  static caseInsensitive(value: string): SimElbV2WildcardPattern {
    return new SimElbV2WildcardPattern(value.match(pattern) ?? [], "iu");
  }

  /**
   * Compile a case insensitive pattern where a backslash makes a wildcard a
   * literal, which is how real ELB compares a query string.
   */
  static escapable(value: string): SimElbV2WildcardPattern {
    return new SimElbV2WildcardPattern(
      value.match(escapablePattern) ?? [],
      "iu",
    );
  }

  /**
   * Whether a value is one this pattern matches.
   */
  matches(value: string): boolean {
    return this.expression.test(value);
  }
}
