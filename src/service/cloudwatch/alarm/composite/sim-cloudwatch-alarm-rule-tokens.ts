import { SimCloudWatchInvalidParameterValueException } from "../../error/sim-cloudwatch.error.js";

/**
 * One token of an alarm rule. A quoted alarm reference is never read as a
 * keyword.
 */
export interface SimCloudWatchRuleToken {
  readonly text: string;
  readonly quoted: boolean;
}

const tokenPattern =
  /\s*(?:(?<punctuation>[(),])|"(?<quoted>(?:[^"\\]|\\.)*)"|(?<word>[^\s(),"]+))/y;

/**
 * Refuse an alarm rule, saying what is wrong with it.
 */
export function simCloudWatchRuleError(
  reason: string,
): SimCloudWatchInvalidParameterValueException {
  return new SimCloudWatchInvalidParameterValueException(
    `The parameter AlarmRule is not valid. ${reason}`,
  );
}

/**
 * Split an alarm rule into tokens.
 */
export function simCloudWatchRuleTokens(
  rule: string,
): readonly SimCloudWatchRuleToken[] {
  const tokens: SimCloudWatchRuleToken[] = [];
  const pattern = new RegExp(tokenPattern);
  const text = rule.trimEnd();

  while (pattern.lastIndex < text.length) {
    const start = pattern.lastIndex;
    const groups = pattern.exec(text)?.groups;

    if (groups === undefined) {
      throw simCloudWatchRuleError(`${text.slice(start)} cannot be read.`);
    }

    const { punctuation, quoted, word } = groups;

    tokens.push(
      quoted === undefined
        ? { text: punctuation ?? word ?? "", quoted: false }
        : { text: quoted.replaceAll(/\\(.)/g, "$1"), quoted: true },
    );
  }

  return tokens;
}
