import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import {
  type SimWafFieldContent,
  requiredSimWafOversizeHandling,
  simWafFieldContent,
  simWafHeaderInspectionLimitBytes,
} from "./sim-waf-field-content.js";
import type {
  SimWafFieldToMatchInput,
  SimWafHeadersFieldInput,
} from "./sim-waf-field-to-match.type.js";
import type { SimWafFieldReader } from "./sim-waf-field-to-match.js";
import { requiredSimWafPatternSelection } from "./sim-waf-match-pattern.js";
import {
  type SimWafNameValue,
  requiredSimWafMatchScope,
  simWafCookies,
  simWafHeaderEntries,
  simWafPatternCandidates,
} from "./sim-waf-request-fields.js";
import { invalidSimWafRule } from "./sim-waf-rule-refusals.js";

const decoder = new TextDecoder();

/** How many headers or cookies WAF reads. */
const mostEntriesRead = 200;

/**
 * Build the reader for the fields whose content WAF stops reading once it
 * reaches its inspection limit.
 *
 * These three are the ones that carry an `OversizeHandling`, because they are
 * the ones a request can make too big to read: a body, a header set, a cookie
 * set.
 */
export function compileSimWafSetField(
  field: SimWafFieldToMatchInput,
  ruleName: string,
): SimWafFieldReader {
  if (field.Headers !== undefined) {
    return entriesReader(field.Headers, ruleName, (request) =>
      simWafHeaderEntries(request.headers),
    );
  }

  if (field.Cookies !== undefined) {
    return entriesReader(field.Cookies, ruleName, (request) =>
      simWafCookies(request.headers),
    );
  }

  if (field.Body === undefined) {
    invalidSimWafRule(ruleName, "FieldToMatch names no field to match on");
  }

  const oversize = requiredSimWafOversizeHandling(
    field.Body.OversizeHandling,
    ruleName,
  );

  return (request): SimWafFieldContent =>
    simWafFieldContent(
      request.body === undefined ? [] : [decoder.decode(request.body)],
      oversize,
      request.bodyInspectionLimitBytes,
    );
}

function entriesReader(
  input: SimWafHeadersFieldInput,
  ruleName: string,
  entries: (request: SimWafInspectedRequest) => readonly SimWafNameValue[],
): SimWafFieldReader {
  const matchScope = requiredSimWafMatchScope(input.MatchScope, ruleName);
  const oversize = requiredSimWafOversizeHandling(
    input.OversizeHandling,
    ruleName,
  );
  const selection = requiredSimWafPatternSelection(
    input.MatchPattern,
    ruleName,
  );

  return (request): SimWafFieldContent => {
    const sent = entries(request);

    if (oversize !== "CONTINUE" && sent.length > mostEntriesRead) {
      return { outcome: oversize === "MATCH" ? "match" : "noMatch" };
    }

    return simWafFieldContent(
      simWafPatternCandidates({
        entries: sent.slice(0, mostEntriesRead),
        selection,
        matchScope,
      }),
      oversize,
      simWafHeaderInspectionLimitBytes,
    );
  };
}
