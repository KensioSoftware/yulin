import { randomUUID } from "node:crypto";

import type { SimWafHeader } from "../web-acl/sim-waf-custom-response.type.js";
import type { SimWafBlockedResponse } from "./sim-waf-blocked-response.js";
import type { SimWafInspectedRequest } from "./sim-waf-inspected-request.js";

/** A namespace in braces. The colon on the end is part of it. */
const placeholder = /\$\{([\w:-]+:)\}/gu;

/** How many placeholders AWS fills in for one string. */
const mostPlaceholders = 10;

/**
 * Fill in the label placeholders of some headers.
 */
export function simWafInterpolatedHeaders(
  headers: readonly SimWafHeader[],
  request: SimWafInspectedRequest,
): readonly SimWafHeader[] {
  return headers.map(({ name, value }) => ({
    name,
    value: simWafInterpolated(value, request),
  }));
}

/**
 * Fill in the label placeholders of a custom response.
 */
export function simWafInterpolatedResponse(
  blocked: SimWafBlockedResponse,
  request: SimWafInspectedRequest,
): SimWafBlockedResponse {
  return {
    ...blocked,
    body: simWafInterpolated(blocked.body, request),
    headers: simWafInterpolatedHeaders(blocked.headers, request),
  };
}

/**
 * Replace each `${namespace:}` in a value with what the labels in the
 * namespace are called within it.
 *
 * The labels are the ones the request has when the rule matches. The namespace
 * is a fully qualified one, unlike the key of a label match. No label in it
 * leaves an empty string.
 *
 * https://docs.aws.amazon.com/waf/latest/developerguide/waf-dynamic-label-interpolation.html
 */
function simWafInterpolated(
  value: string,
  request: SimWafInspectedRequest,
): string {
  let filled = 0;

  return value.replaceAll(placeholder, (written, namespace: string) => {
    filled += 1;

    return filled > mostPlaceholders ? written : resolved(namespace, request);
  });
}

function resolved(namespace: string, request: SimWafInspectedRequest): string {
  switch (namespace) {
    case "awswaf:ip:": {
      return request.sourceIp;
    }
    case "awswaf:request_id:": {
      return randomUUID();
    }
    default: {
      // The two TLS fingerprints come out empty, since no request here has one.
      return request.labels
        .within(namespace)
        .map((label) => label.slice(namespace.length))
        .join(",");
    }
  }
}
