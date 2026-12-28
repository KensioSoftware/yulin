import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import {
  type SimLogsPatternToken,
  type SimLogsPatternTokenKind,
  simLogsPatternTokens,
} from "./sim-logs-pattern-token.js";

/**
 * How many regular expressions one structured pattern may carry.
 */
const maximumRegexes = 2;

/**
 * Whether a log event, or a field of one, satisfies part of a pattern.
 */
export type SimLogsPatternTest<Subject> = (subject: Subject) => boolean;

/**
 * Reads the tokens of a structured filter pattern in order.
 */
export class SimLogsPatternReader {
  readonly #tokens: readonly SimLogsPatternToken[];
  #position = 0;

  constructor(pattern: string) {
    this.#tokens = simLogsPatternTokens(pattern);

    if (this.regexCount > maximumRegexes) {
      throw simLogsInvalidFilterPattern(
        `a JSON or space-delimited pattern may contain at most ` +
          `${maximumRegexes} regular expressions`,
      );
    }
  }

  /**
   * How many regular expressions the pattern carries.
   */
  get regexCount(): number {
    return this.#tokens.filter((token) => token.kind === "regex").length;
  }

  /**
   * Whether every token has been read.
   */
  get atEnd(): boolean {
    return this.#position >= this.#tokens.length;
  }

  /**
   * The next token, without reading past it.
   */
  peek(): SimLogsPatternToken | undefined {
    return this.#tokens.at(this.#position);
  }

  /**
   * Read the next token where it is the one given, and say whether it was.
   */
  accept(kind: SimLogsPatternTokenKind, text: string): boolean {
    const next = this.peek();

    if (next?.kind !== kind || next.text !== text) {
      return false;
    }

    this.#position += 1;

    return true;
  }

  /**
   * Read the next token, which has to be one of the kinds given.
   */
  take(
    expected: string,
    ...kinds: readonly SimLogsPatternTokenKind[]
  ): SimLogsPatternToken {
    const next = this.peek();

    if (next === undefined || !kinds.includes(next.kind)) {
      throw simLogsInvalidFilterPattern(
        `expected ${expected} but found ${next?.text ?? "the end"}`,
      );
    }

    this.#position += 1;

    return next;
  }

  /**
   * Refuse a pattern with anything left to read.
   */
  finish(): void {
    if (!this.atEnd) {
      throw simLogsInvalidFilterPattern(
        `did not expect ${String(this.peek()?.text)}`,
      );
    }
  }

  /**
   * Read conditions joined by `&&` and `||`, with brackets around any of them.
   *
   * `&&` binds more tightly than `||`, and brackets more tightly than both.
   */
  expression<Subject>(
    condition: () => SimLogsPatternTest<Subject>,
  ): SimLogsPatternTest<Subject> {
    const alternatives = [this.conjunction(condition)];

    while (this.accept("symbol", "||")) {
      alternatives.push(this.conjunction(condition));
    }

    return (subject) => alternatives.some((test) => test(subject));
  }

  private conjunction<Subject>(
    condition: () => SimLogsPatternTest<Subject>,
  ): SimLogsPatternTest<Subject> {
    const required = [this.bracketed(condition)];

    while (this.accept("symbol", "&&")) {
      required.push(this.bracketed(condition));
    }

    return (subject) => required.every((test) => test(subject));
  }

  private bracketed<Subject>(
    condition: () => SimLogsPatternTest<Subject>,
  ): SimLogsPatternTest<Subject> {
    if (!this.accept("symbol", "(")) {
      return condition();
    }

    const inside = this.expression(condition);

    this.closeBracket();

    return inside;
  }

  private closeBracket(): void {
    if (!this.accept("symbol", ")")) {
      throw simLogsInvalidFilterPattern("a bracket was not closed");
    }
  }
}
