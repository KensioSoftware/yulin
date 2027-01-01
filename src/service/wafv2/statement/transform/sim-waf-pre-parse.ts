import type { SimWafFieldToMatchInput } from "../sim-waf-field-to-match.type.js";
import { invalidSimWafRule } from "../sim-waf-rule-refusals.js";
import {
  compileSimWafTransformations,
  type SimWafTextTransform,
  type SimWafTextTransformationInput,
} from "../sim-waf-text-transformation.js";
import { simWafUrlDecode } from "../sim-waf-url-decode.js";
import { simWafUrlDecodeUnicode } from "./sim-waf-escape-decode.js";

const transforms = new Map<string, SimWafTextTransform>([
  ["NONE", (value): string => value],
  ["URL_DECODE", simWafUrlDecode],
  ["URL_DECODE_UNI", simWafUrlDecodeUnicode],
  ["COMBINE_DUPLICATE_QUERY_ARGS_BY_COMMA", combineDuplicates],
  [
    "REPLACE_SEMICOLONS_WITH_AMPERSANDS",
    (value): string => value.replaceAll(";", "&"),
  ],
]);

/**
 * Build what a rule does to the query string before it is split into
 * arguments.
 *
 * AWS takes these for the two fields that read query arguments, and refuses
 * them on any other.
 */
export function compileSimWafPreParse(
  transformations: readonly SimWafTextTransformationInput[] | undefined,
  field: SimWafFieldToMatchInput | undefined,
  ruleName: string,
): SimWafTextTransform {
  if (
    transformations !== undefined &&
    field?.SingleQueryArgument === undefined &&
    field?.AllQueryArguments === undefined
  ) {
    invalidSimWafRule(
      ruleName,
      "PreParseTextTransformations apply to SingleQueryArgument and " +
        "AllQueryArguments",
    );
  }

  return compileSimWafTransformations(transformations, transforms, ruleName);
}

/**
 * Join the values of a repeated query argument at the place the first of them
 * was. `a=1&b=2&a=3` becomes `a=1,3&b=2`.
 */
function combineDuplicates(queryString: string): string {
  const combined = new Map<string, readonly string[]>();

  for (const pair of queryString.split("&")) {
    const [name = "", ...value] = pair.split("=");

    combined.set(name, [...(combined.get(name) ?? []), value.join("=")]);
  }

  return combined
    .entries()
    .map(([name, values]) => `${name}=${values.join(",")}`)
    .toArray()
    .join("&");
}
