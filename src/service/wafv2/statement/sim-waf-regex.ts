/**
 * What came of reading one WAFv2 regular expression.
 *
 * `unsimulated` is a construct WAF takes that a JavaScript expression has no
 * equivalent of. `invalid` is one WAF refuses.
 */
export type SimWafRegexReading =
  | { readonly outcome: "compiled"; readonly expression: RegExp }
  | { readonly outcome: "unsimulated"; readonly construct: string }
  | { readonly outcome: "invalid" };

/** The POSIX classes, as the ranges a JavaScript class writes them in. */
const posixClasses = new Map<string, string>([
  ["alnum", "0-9A-Za-z"],
  ["alpha", "A-Za-z"],
  ["blank", String.raw`\t `],
  ["cntrl", String.raw`\x00-\x1F\x7F`],
  ["digit", "0-9"],
  ["graph", String.raw`\x21-\x7E`],
  ["lower", "a-z"],
  ["print", String.raw`\x20-\x7E`],
  ["punct", String.raw`!-\/:-@\[-\`{-~`],
  ["space", String.raw`\t-\r `],
  ["upper", "A-Z"],
  ["word", String.raw`\w`],
  ["xdigit", "0-9A-Fa-f"],
]);

/** Escapes PCRE has and JavaScript reads as the letter itself. */
const translatedEscapes = new Map<string, string>([
  [String.raw`\A`, String.raw`(?<![\s\S])`],
  [String.raw`\z`, String.raw`(?![\s\S])`],
  [String.raw`\Z`, String.raw`(?=\n?(?![\s\S]))`],
  [String.raw`\h`, String.raw`[\t ]`],
  [String.raw`\a`, String.raw`\x07`],
  [String.raw`\e`, String.raw`\x1B`],
]);

/**
 * The constructs AWS says it does not support, which are backreferences,
 * subroutines, conditionals, atomic groups, control verbs, callouts and three
 * escapes.
 */
const refusedByWaf = /^(?:\\[CKRgk]|\(\?(?:[&(+>CPR]|\d|-\d)|\(\*)/u;

/** Escapes with no JavaScript equivalent without the unicode flag. */
const unsimulatedEscape = /^\\[EGHNPVXp]$/u;

/**
 * The parts of an expression that can mean something else in PCRE. Everything
 * between them is written the same way in both.
 */
const constructs =
  /\\Q[\s\S]*?(?:\\E|$)|\\x\{[\dA-Fa-f]+\}|\\x[\dA-Fa-f]{0,2}|\\\d+|\\[\s\S]|\[:\^?[a-z]+:\]|\[\^?\]?|\]|\(\?#[^)]*\)|\(\?[A-Za-z^-]+\)|\(\?P<(?=[A-Z_a-z])|\(\?(?:-?\d|[\s\S])|\(\*/gu;

/** The option letters JavaScript has too. */
const leadingOptions = /^\(\?(?<options>[ims]+)\)/u;

class UnreadableRegex extends Error {
  constructor(readonly reading: SimWafRegexReading) {
    super();
  }
}

/**
 * Read one WAFv2 regular expression.
 *
 * WAF matches without anchoring. A pattern claims a value when it is found
 * anywhere in it. Matching is case sensitive unless the pattern starts with
 * `(?i)` or the rule asked for a LOWERCASE transformation.
 *
 * WAF's dialect is a subset of PCRE. The parts that JavaScript writes another
 * way are translated, and a construct it has no way to write is reported so
 * the rule can be held. Compiling that one as it stands would give an
 * expression matching something else: JavaScript reads `\A` as the letter A.
 *
 * The pattern is compiled without the unicode flag, which rejects escapes that
 * PCRE accepts.
 */
export function readSimWafRegex(pattern: string): SimWafRegexReading {
  const options = leadingOptions.exec(pattern);
  const flags = [...new Set(options?.groups?.["options"])].join("");

  try {
    const source = translated(pattern.slice(options?.[0].length ?? 0));

    /*
     * The pattern comes from whoever wrote the web ACL, never from a request,
     * so a pattern that backtracks badly holds up that author's own test run
     * and nothing else. Real WAF bounds the expression instead, at 200
     * characters and its own capacity units.
     */
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return { outcome: "compiled", expression: new RegExp(source, flags) };
  } catch (error) {
    return error instanceof UnreadableRegex
      ? error.reading
      : { outcome: "invalid" };
  }
}

function translated(pattern: string): string {
  let inClass = false;
  const mostGroups = pattern.split("(").length - 1;

  return pattern.replaceAll(constructs, (construct) => {
    if (construct.startsWith("[:")) {
      if (!inClass) {
        throw new UnreadableRegex({ outcome: "invalid" });
      }

      return posixClass(construct);
    }

    if (construct.startsWith("[")) {
      return openedClass();
    }

    if (construct === "]") {
      inClass = false;

      return construct;
    }

    if (/^\\\d/u.test(construct)) {
      return numericEscape(construct, inClass ? undefined : mostGroups);
    }

    return inClass ? classConstruct(construct) : bareConstruct(construct);

    function openedClass(): string {
      if (inClass) {
        return construct;
      }

      inClass = true;

      // A bracket straight after the opening one is a member of the class.
      return construct.replace("]", String.raw`\]`);
    }
  });
}

/**
 * Read a backslash and the digits after it, which is a character by its octal
 * code or a backreference.
 *
 * PCRE takes `\1` to `\9` as backreferences, and a larger number when the
 * pattern has that many groups. A class holds no backreference, and
 * `mostGroups` is left out for one. The character is written at a fixed width,
 * which keeps a digit after it apart once a comment between them is gone.
 */
function numericEscape(
  construct: string,
  mostGroups: number | undefined,
): string {
  const digits = construct.slice(1);
  const [octal] = /^[0-7]{1,3}/u.exec(digits) ?? [];
  const isBackreference =
    mostGroups !== undefined &&
    !digits.startsWith("0") &&
    (octal === undefined || Number(digits) <= Math.max(9, mostGroups));

  if (isBackreference) {
    throw new UnreadableRegex({ outcome: "invalid" });
  }

  return octal === undefined
    ? construct
    : codePoint(Number.parseInt(octal, 8), construct) +
        digits.slice(octal.length);
}

function posixClass(construct: string): string {
  const ranges = posixClasses.get(construct.slice(2, -2));

  if (ranges === undefined) {
    throw new UnreadableRegex({ outcome: "unsimulated", construct });
  }

  return ranges;
}

function classConstruct(construct: string): string {
  return construct.startsWith("(")
    ? construct
    : (sharedConstruct(construct) ??
        (construct === String.raw`\h` ? String.raw`\t ` : construct));
}

function bareConstruct(construct: string): string {
  if (construct !== "(?P<" && refusedByWaf.test(construct)) {
    throw new UnreadableRegex({ outcome: "invalid" });
  }

  if (construct.startsWith("(?#")) {
    return "";
  }

  if (construct === "(?P<") {
    return "(?<";
  }

  // Options set part of the way through apply to the rest of their group, and
  // JavaScript only sets options on a group of their own.
  if (/^\(\?(?:[A-Za-z^-]+\)|[^!#:<=ims-])$/u.test(construct)) {
    throw new UnreadableRegex({ outcome: "unsimulated", construct });
  }

  return (
    sharedConstruct(construct) ?? translatedEscapes.get(construct) ?? construct
  );
}

/**
 * What a construct is written as both inside a class and outside one.
 */
function sharedConstruct(construct: string): string | undefined {
  if (construct.startsWith(String.raw`\Q`)) {
    return RegExp.escape(construct.slice(2).replace(/\\E$/u, ""));
  }

  if (construct.startsWith(String.raw`\x{`)) {
    return codePoint(Number.parseInt(construct.slice(3, -1), 16), construct);
  }

  if (construct.startsWith(String.raw`\x`)) {
    return codePoint(Number.parseInt(`0${construct.slice(2)}`, 16), construct);
  }

  if (unsimulatedEscape.test(construct)) {
    throw new UnreadableRegex({ outcome: "unsimulated", construct });
  }

  return undefined;
}

function codePoint(value: number, construct: string): string {
  if (value > 0xff_ff) {
    throw new UnreadableRegex({ outcome: "unsimulated", construct });
  }

  return String.raw`\u${value.toString(16).padStart(4, "0")}`;
}
