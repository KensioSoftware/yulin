import { SimElbV2ValidationError } from "../error/sim-elbv2.error.js";

/**
 * The parts of an expression whose meaning is not their characters': an
 * escape, a character class, and the opening of a lookaround group.
 *
 * A class is taken whole, so what looks like a lookaround inside one is read as
 * the characters it holds.
 */
const syntax = /\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|\(\?<?[=!]/gu;

/**
 * A backreference, by number or by name.
 */
const backreference = /^\\[1-9k]/u;

/**
 * A Unicode character class such as `\p{L}`, on its own or inside a class.
 */
const unicodeClass = /^(?:\\|\[(?:\\[^pP]|[^\\])*\\)[pP]/u;

/**
 * The name of something the expression uses that ELB does not support.
 *
 * JavaScript has no syntax for the rest of what ELB leaves out, which is atomic
 * groups, possessive quantifiers, subroutines and recursion, so an expression
 * using one of those does not compile here.
 */
function unsupportedFeature(source: string): string | undefined {
  for (const [token] of source.matchAll(syntax)) {
    if (token.startsWith("(")) {
      return "a lookaround";
    }

    if (backreference.test(token)) {
      return "a backreference";
    }

    if (unicodeClass.test(token)) {
      return "a Unicode character class";
    }
  }

  return undefined;
}

/**
 * Compile a regular expression a rule was written with, or refuse it.
 *
 * Conditions and transforms leave out the same features, and JavaScript
 * supports three of them. Those are looked for before compiling, since a test
 * would otherwise pass on an expression AWS refuses.
 *
 * The expression is compiled without the `u` flag, which would refuse escapes
 * such as `\-` that ELB takes.
 */
export function requireSimElbV2Regex(
  source: string,
  described: string,
  flags = "",
): RegExp {
  const unsupported = unsupportedFeature(source);

  if (unsupported !== undefined) {
    throw new SimElbV2ValidationError(
      `The ${described} regular expression '${source}' uses ${unsupported}, ` +
        `which ELB does not support`,
    );
  }

  try {
    // Written by whoever wrote the rule, and never carried on a request.
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(source, flags);
  } catch (error) {
    throw new SimElbV2ValidationError(
      `The ${described} regular expression '${source}' cannot be compiled: ${String(
        error,
      )}`,
    );
  }
}
