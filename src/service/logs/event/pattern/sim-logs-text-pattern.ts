import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import {
  type SimLogsFilterTerm,
  type SimLogsFilterTermKind,
  simLogsFilterTerms,
} from "./sim-logs-filter-terms.js";
import type {
  SimLogsCompiledPattern,
  SimLogsPatternMatch,
} from "./sim-logs-structured-pattern.js";

/**
 * A plain text pattern takes no fields out of the event it matches.
 */
const textMatch: SimLogsPatternMatch = {
  extractedValues: {},
  read: (): string | undefined => undefined,
};

/**
 * A plain text filter pattern, such as `ERROR -Throttling`.
 *
 * Terms are matched as case sensitive substrings. Required terms must all
 * appear and excluded terms must not. A pattern made only of `?` alternatives
 * needs one of them, and CloudWatch Logs ignores the alternatives in a pattern
 * holding any other term.
 */
export class SimLogsTextPattern implements SimLogsCompiledPattern {
  readonly regexCount: number;
  readonly #terms: readonly SimLogsFilterTerm[];

  constructor(pattern: string) {
    this.#terms = simLogsFilterTerms(pattern);
    this.regexCount = this.#terms.filter(
      (term) => term.regex !== undefined,
    ).length;
  }

  match(message: string): SimLogsPatternMatch | undefined {
    if (!this.matches(message)) {
      return undefined;
    }

    return textMatch;
  }

  checkReference(reference: string): void {
    throw simLogsInvalidFilterPattern(
      `${reference} names a field of the log event, and only a JSON or ` +
        `space-delimited pattern reads fields`,
    );
  }

  private matches(message: string): boolean {
    const alternatives = this.ofKind("optional");

    if (this.#terms.length > 0 && alternatives.length === this.#terms.length) {
      return alternatives.some((term) => appears(term, message));
    }

    return (
      this.ofKind("required").every((term) => appears(term, message)) &&
      this.ofKind("excluded").every((term) => !appears(term, message))
    );
  }

  private ofKind(kind: SimLogsFilterTermKind): readonly SimLogsFilterTerm[] {
    return this.#terms.filter((term) => term.kind === kind);
  }
}

/**
 * Whether a term appears in a log event message.
 */
function appears(term: SimLogsFilterTerm, message: string): boolean {
  return term.regex?.test(message) ?? message.includes(term.text);
}
