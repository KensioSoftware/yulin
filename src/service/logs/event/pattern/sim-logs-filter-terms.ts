import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import { simLogsPatternRegex } from "./sim-logs-pattern-regex.js";

export type SimLogsFilterTermKind = "required" | "optional" | "excluded";

export interface SimLogsFilterTerm {
  readonly kind: SimLogsFilterTermKind;
  readonly text: string;

  /** Set where the term is a regular expression between two `%`. */
  readonly regex: RegExp | undefined;
}

const termKindsByPrefix = new Map<string, SimLogsFilterTermKind>([
  ["?", "optional"],
  ["-", "excluded"],
]);

const quote = '"';
const escape = "\\";

/**
 * Read the terms out of a plain text CloudWatch Logs filter pattern.
 *
 * A term is a bare word, a quoted phrase or a regular expression between two
 * `%`, optionally prefixed with `?` to make it one of the alternatives or `-`
 * to exclude it. Whitespace separates terms, and a bare word cannot hold any.
 *
 * The scan reads characters with `charAt` rather than by index, which answers
 * with the empty string past the end instead of undefined. That keeps the
 * whole of this file free of both the assertions and the bounds checks an
 * indexed scan would need for a position the loop conditions already rule out.
 */
export function simLogsFilterTerms(
  pattern: string,
): readonly SimLogsFilterTerm[] {
  const terms: SimLogsFilterTerm[] = [];
  let index = 0;

  while (index < pattern.length) {
    const character = pattern.charAt(index);

    if (/\s/.test(character)) {
      index += 1;
      continue;
    }

    const kind = termKindsByPrefix.get(character);
    const start = kind === undefined ? index : index + 1;
    const read = readTerm(pattern, start);

    if (read.text.length === 0) {
      throw simLogsInvalidFilterPattern("a term was empty");
    }

    terms.push({
      kind: kind ?? "required",
      text: read.text,
      regex: read.regex,
    });
    index = read.next;
  }

  return terms;
}

interface SimLogsFilterTermRead {
  readonly text: string;
  readonly regex?: RegExp;
  readonly next: number;
}

/**
 * Read one term, by the character it opens with.
 */
function readTerm(pattern: string, start: number): SimLogsFilterTermRead {
  if (pattern.charAt(start) === quote) {
    return readQuoted(pattern, start);
  }

  return readRegex(pattern, start) ?? readBare(pattern, start);
}

/**
 * Read a regular expression, which runs from one `%` to the next.
 *
 * A `%` with no partner is part of an ordinary word.
 */
function readRegex(
  pattern: string,
  start: number,
): SimLogsFilterTermRead | undefined {
  const found = /^%([^%]+)%(?=\s|$)/.exec(pattern.slice(start));

  if (found === null) {
    return undefined;
  }

  const [whole, source = ""] = found;

  return {
    text: source,
    regex: simLogsPatternRegex(source),
    next: start + whole.length,
  };
}

/**
 * Read a quoted phrase, which may hold spaces and escaped quotes.
 */
function readQuoted(pattern: string, start: number): SimLogsFilterTermRead {
  let text = "";
  let index = start + 1;

  while (index < pattern.length) {
    const character = pattern.charAt(index);

    if (character === escape && index + 1 < pattern.length) {
      text += pattern.charAt(index + 1);
      index += 2;
      continue;
    }

    if (character === quote) {
      return { text, next: index + 1 };
    }

    text += character;
    index += 1;
  }

  throw simLogsInvalidFilterPattern("a quoted term was not closed");
}

/**
 * Read a bare word, which runs to the next space.
 */
function readBare(pattern: string, start: number): SimLogsFilterTermRead {
  const remainder = pattern.slice(start);
  const length = remainder.search(/\s/);
  const text = length === -1 ? remainder : remainder.slice(0, length);

  return { text, next: start + text.length };
}
