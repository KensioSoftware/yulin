import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import type { SimWafFieldContent } from "./sim-waf-field-content.js";
import type {
  SimWafFieldToMatchInput,
  SimWafNamedFieldInput,
} from "./sim-waf-field-to-match.type.js";
import { isOneOf } from "../../../util/type-guard/one-of.js";
import { compileSimWafJsonBody } from "./json/sim-waf-json-body.js";
import type { SimWafTextTransform } from "./sim-waf-text-transformation.js";
import { compileSimWafSetField } from "./sim-waf-set-field.js";
import {
  type SimWafNameValue,
  simWafQueryArguments,
} from "./sim-waf-request-fields.js";
import { invalidSimWafRule } from "./sim-waf-rule-refusals.js";
import { refuseUnsimulatedSimWafField } from "./sim-waf-unsimulated-field.js";

/**
 * How a compiled rule reads the field it inspects.
 */
export type SimWafFieldReader = (
  request: SimWafInspectedRequest,
) => SimWafFieldContent;

/**
 * Build the reader a rule uses to get at the part of a request it inspects.
 *
 * A reader answers with every string the field held, because several of the
 * field kinds hold more than one: all the query arguments, all the headers a
 * pattern selected. A statement matches when any of them matches, which is
 * what WAF does.
 */
export function compileSimWafFieldToMatch(
  field: SimWafFieldToMatchInput | undefined,
  ruleName: string,
  preParse: SimWafTextTransform = asReceived,
): SimWafFieldReader {
  if (field === undefined) {
    invalidSimWafRule(ruleName, "FieldToMatch is required");
  }

  refuseUnsimulatedSimWafField(field, ruleName);

  return compileWholeField(field, ruleName, preParse);
}

/**
 * What a rule with no pre-parse text transformation does to a query string.
 */
function asReceived(queryString: string): string {
  return queryString;
}

/**
 * The fields that are read whole, with nothing to select within them.
 */
function compileWholeField(
  field: SimWafFieldToMatchInput,
  ruleName: string,
  preParse: SimWafTextTransform,
): SimWafFieldReader {
  if (field.UriPath !== undefined) {
    return (request): SimWafFieldContent => inspect([request.uriPath]);
  }

  if (field.QueryString !== undefined) {
    return (request): SimWafFieldContent => inspect([request.queryString]);
  }

  if (field.Method !== undefined) {
    return (request): SimWafFieldContent => inspect([request.method]);
  }

  if (field.AllQueryArguments !== undefined) {
    return (request): SimWafFieldContent =>
      inspect(values(queryArguments(request, preParse)));
  }

  if (field.UriFragment !== undefined) {
    return fragmentReader(field.UriFragment.FallbackBehavior, ruleName);
  }

  return compileNamedField(field, ruleName, preParse);
}

/**
 * The fields that name what they read within a set.
 */
function compileNamedField(
  field: SimWafFieldToMatchInput,
  ruleName: string,
  preParse: SimWafTextTransform,
): SimWafFieldReader {
  if (field.SingleQueryArgument !== undefined) {
    const wanted = requiredName(field.SingleQueryArgument, ruleName);

    return (request): SimWafFieldContent => {
      const named = queryArguments(request, preParse).filter(
        (argument) => argument.name === wanted,
      );

      return inspect(values(named));
    };
  }

  if (field.SingleHeader !== undefined) {
    const wanted = requiredName(field.SingleHeader, ruleName);

    return (request): SimWafFieldContent =>
      inspect(headerValues(request.headers, wanted));
  }

  return field.JsonBody === undefined
    ? compileSimWafSetField(field, ruleName)
    : compileSimWafJsonBody(field.JsonBody, ruleName);
}

function queryArguments(
  request: SimWafInspectedRequest,
  preParse: SimWafTextTransform,
): readonly SimWafNameValue[] {
  return simWafQueryArguments(preParse(request.queryString));
}

/**
 * Read the fragment of the request URL.
 *
 * Browsers and SDKs keep a fragment to themselves, and few requests have one.
 * The fallback behaviour is what decides for a request without.
 */
function fragmentReader(
  fallback: string | undefined,
  ruleName: string,
): SimWafFieldReader {
  const wanted = fallback ?? "NO_MATCH";

  if (!isOneOf(["MATCH", "NO_MATCH"], wanted)) {
    invalidSimWafRule(
      ruleName,
      `The UriFragment fallback behavior ${wanted} is MATCH or NO_MATCH`,
    );
  }

  const missing: SimWafFieldContent = {
    outcome: wanted === "MATCH" ? "match" : "noMatch",
  };

  return (request): SimWafFieldContent =>
    request.uriFragment === "" ? missing : inspect([request.uriFragment]);
}

function inspect(candidates: readonly string[]): SimWafFieldContent {
  return { outcome: "inspect", candidates };
}

function values(entries: readonly SimWafNameValue[]): readonly string[] {
  return entries.map((entry) => entry.value);
}

/**
 * Every value a header carries.
 *
 * The Headers class joins repeats with a comma, and WAF inspects the joined
 * value the same way, so this is one candidate or none.
 */
function headerValues(headers: Headers, name: string): readonly string[] {
  const value = headers.get(name);

  return value === null ? [] : [value];
}

function requiredName(field: SimWafNamedFieldInput, ruleName: string): string {
  if (field.Name === undefined || field.Name === "") {
    invalidSimWafRule(ruleName, "The field to match needs a Name");
  }

  return field.Name.toLowerCase();
}
