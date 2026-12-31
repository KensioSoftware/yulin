import { refuseSimWafRuleInput } from "./sim-waf-rule-refusals.js";
import { simWafUrlDecode } from "./sim-waf-url-decode.js";
import {
  simWafCommandLine,
  simWafCompressWhitespace,
  simWafLowerCase,
  simWafNormalizePath,
  simWafNormalizeWindowsPath,
  simWafUnixCommandLine,
  simWafWindowsCommandLine,
} from "./transform/sim-waf-clean-text.js";
import {
  simWafBase64Decode,
  simWafBase64DecodeExtended,
  simWafHexDecode,
  simWafSqlHexDecode,
} from "./transform/sim-waf-encoded-decode.js";
import {
  simWafCssDecode,
  simWafEscapeSequenceDecode,
  simWafJsDecode,
  simWafJsDecodeExtended,
  simWafUrlDecodeUnicode,
} from "./transform/sim-waf-escape-decode.js";
import { simWafHtmlEntityDecode } from "./transform/sim-waf-html-entities.js";

/**
 * Minimal structural WAFv2 text transformation.
 */
export interface SimWafTextTransformationInput {
  readonly Priority?: number | undefined;
  readonly Type?: string | undefined;
}

/**
 * What a rule does to a field before it matches against it.
 */
export type SimWafTextTransform = (value: string) => string;

/**
 * Every whitespace character a WAF transformation knows, one at a time.
 */
const whitespace = /[\f\n\r\t\v\u{20}\u{A0}]/gu;

const transforms = new Map<string, SimWafTextTransform>([
  ["NONE", (value): string => value],
  ["BASE64_DECODE", simWafBase64Decode],
  ["BASE64_DECODE_EXT", simWafBase64DecodeExtended],
  ["CMD_LINE", simWafCommandLine],
  ["CMD_LINE_UNIX", simWafUnixCommandLine],
  ["CMD_LINE_WIN", simWafWindowsCommandLine],
  ["COMPRESS_WHITE_SPACE", simWafCompressWhitespace],
  ["CSS_DECODE", simWafCssDecode],
  ["ESCAPE_SEQ_DECODE", simWafEscapeSequenceDecode],
  ["HEX_DECODE", simWafHexDecode],
  ["HTML_ENTITY_DECODE", simWafHtmlEntityDecode],
  ["JS_DECODE", simWafJsDecode],
  ["JS_DECODE_EXT", simWafJsDecodeExtended],
  ["LOWERCASE", simWafLowerCase],
  ["NORMALIZE_PATH", simWafNormalizePath],
  ["NORMALIZE_PATH_WIN", simWafNormalizeWindowsPath],
  ["REMOVE_COMMENTS_CHAR", replacing(/\/\*|\*\/|--|#/gu, "")],
  ["REMOVE_NULLS", replacing(/\0/gu, "")],
  ["REMOVE_WHITESPACE", replacing(whitespace, "")],
  ["REPLACE_COMMENTS", replacing(/\/\*[\s\S]*?(?:\*\/|$)/gu, " ")],
  ["REPLACE_NULLS", replacing(/\0/gu, " ")],
  ["SQL_HEX_DECODE", simWafSqlHexDecode],
  ["TRIM", (value): string => value.trim()],
  ["TRIM_LEFT", (value): string => value.trimStart()],
  ["TRIM_RIGHT", (value): string => value.trimEnd()],
  ["UPPERCASE", upperCase],
  ["URL_DECODE", simWafUrlDecode],
  ["URL_DECODE_UNI", simWafUrlDecodeUnicode],
]);

/**
 * Build the transformation a rule applies to every field it reads.
 */
export function compileSimWafTextTransformations(
  transformations: readonly SimWafTextTransformationInput[] | undefined,
  ruleName: string,
): SimWafTextTransform {
  return compileSimWafTransformations(transformations, transforms, ruleName);
}

/**
 * Build one transformation out of the ones a rule lists.
 *
 * WAF applies them in ascending `Priority` rather than in the order they were
 * written, so lowercasing after decoding is a different rule from decoding
 * after lowercasing however the list is arranged.
 */
export function compileSimWafTransformations(
  transformations: readonly SimWafTextTransformationInput[] | undefined,
  known: ReadonlyMap<string, SimWafTextTransform>,
  ruleName: string,
): SimWafTextTransform {
  const ordered = (transformations ?? [])
    .toSorted((left, right) => (left.Priority ?? 0) - (right.Priority ?? 0))
    .map((transformation) =>
      requiredTransform(transformation, known, ruleName),
    );

  return (value): string => {
    let transformed = value;

    for (const transform of ordered) {
      transformed = transform(transformed);
    }

    return transformed;
  };
}

/**
 * Find a transformation, stopping the rule at one that is not simulated.
 *
 * `MD5` and `SHA256` give raw bytes, and a rule here compares text.
 * AWS does not document what `UTF8_TO_UNICODE` writes.
 */
function requiredTransform(
  transformation: SimWafTextTransformationInput,
  known: ReadonlyMap<string, SimWafTextTransform>,
  ruleName: string,
): SimWafTextTransform {
  const transform = known.get(transformation.Type ?? "");

  if (transform === undefined) {
    refuseSimWafRuleInput(
      ruleName,
      `the text transformation ${String(transformation.Type)}`,
      `the simulated ones are ${known.keys().toArray().join(", ")}`,
    );
  }

  return transform;
}

function replacing(
  characters: RegExp,
  replacement: string,
): SimWafTextTransform {
  return (value): string => value.replaceAll(characters, () => replacement);
}

function upperCase(value: string): string {
  return value.replaceAll(/[a-z]+/gu, (letters) => letters.toUpperCase());
}
