import { isOneOf } from "../../../../util/type-guard/one-of.js";
import {
  requiredSimWafOversizeHandling,
  type SimWafFieldContent,
  simWafFieldContent,
} from "../sim-waf-field-content.js";
import type { SimWafFieldReader } from "../sim-waf-field-to-match.js";
import {
  requiredSimWafMatchScope,
  type SimWafMatchScope,
} from "../sim-waf-request-fields.js";
import { invalidSimWafRule } from "../sim-waf-rule-refusals.js";
import {
  type SimWafJsonElement,
  simWafJsonElements,
  type SimWafJsonReading,
} from "./sim-waf-json-elements.js";

/**
 * Minimal structural WAFv2 JsonBody.
 */
export interface SimWafJsonBodyInput {
  readonly MatchPattern?:
    | {
        readonly All?: unknown;
        readonly IncludedPaths?: readonly string[] | undefined;
      }
    | undefined;
  readonly MatchScope?: string | undefined;
  readonly InvalidFallbackBehavior?: string | undefined;
  readonly OversizeHandling?: string | undefined;
}

type SimWafInvalidJsonBehavior =
  | "EVALUATE_AS_STRING"
  | "MATCH"
  | "NO_MATCH"
  | undefined;

const decoder = new TextDecoder();

/**
 * Build the reader for a rule inspecting the parsed JSON of a request body.
 *
 * The body is cut to its inspection limit first and parsed after. A body cut
 * short will not parse to its end, and the rule's fallback behaviour then
 * decides.
 */
export function compileSimWafJsonBody(
  field: SimWafJsonBodyInput,
  ruleName: string,
): SimWafFieldReader {
  const matchScope = requiredSimWafMatchScope(field.MatchScope, ruleName);
  const isIncluded = includedPaths(field, ruleName);
  const invalid = invalidBehavior(field.InvalidFallbackBehavior, ruleName);
  const oversize = requiredSimWafOversizeHandling(
    field.OversizeHandling,
    ruleName,
  );

  return (request): SimWafFieldContent => {
    const read = simWafFieldContent(
      request.body === undefined ? [] : [decoder.decode(request.body)],
      oversize,
      request.bodyInspectionLimitBytes,
    );

    if (read.outcome !== "inspect") {
      return read;
    }

    const [body = ""] = read.candidates;

    return body === ""
      ? read
      : elementContent(
          body,
          simWafJsonElements(body),
          invalid,
          (element) => isInScope(element, matchScope) && isIncluded(element),
        );
  };
}

function elementContent(
  body: string,
  reading: SimWafJsonReading,
  invalid: SimWafInvalidJsonBehavior,
  isInspected: (element: SimWafJsonElement) => boolean,
): SimWafFieldContent {
  if (invalid !== undefined && !reading.complete) {
    return invalidContent(body, invalid);
  }

  return {
    outcome: "inspect",
    candidates: reading.elements
      .filter((element) => isInspected(element))
      .map((element) => element.text),
  };
}

function invalidContent(
  body: string,
  invalid: Exclude<SimWafInvalidJsonBehavior, undefined>,
): SimWafFieldContent {
  switch (invalid) {
    case "EVALUATE_AS_STRING": {
      return { outcome: "inspect", candidates: [body] };
    }
    case "MATCH": {
      return { outcome: "match" };
    }
    case "NO_MATCH": {
      return { outcome: "noMatch" };
    }
  }
}

function isInScope(
  element: SimWafJsonElement,
  matchScope: SimWafMatchScope,
): boolean {
  return matchScope === "ALL" || matchScope === element.kind;
}

/**
 * Read which elements a rule includes, which is all of them or the ones at and
 * under some JSON Pointer paths.
 */
function includedPaths(
  field: SimWafJsonBodyInput,
  ruleName: string,
): (element: SimWafJsonElement) => boolean {
  const { All: all, IncludedPaths: paths } = field.MatchPattern ?? {};

  if ((all === undefined) === (paths === undefined) || paths?.length === 0) {
    invalidSimWafRule(
      ruleName,
      "A JsonBody match pattern names All or at least one of IncludedPaths",
    );
  }

  return (element): boolean =>
    paths?.some(
      (path) =>
        element.pointer === path || element.pointer.startsWith(`${path}/`),
    ) ?? true;
}

function invalidBehavior(
  behavior: string | undefined,
  ruleName: string,
): SimWafInvalidJsonBehavior {
  if (
    behavior !== undefined &&
    !isOneOf(["EVALUATE_AS_STRING", "MATCH", "NO_MATCH"], behavior)
  ) {
    invalidSimWafRule(
      ruleName,
      `The JsonBody fallback behavior ${behavior} is EVALUATE_AS_STRING, ` +
        `MATCH or NO_MATCH`,
    );
  }

  return behavior;
}
