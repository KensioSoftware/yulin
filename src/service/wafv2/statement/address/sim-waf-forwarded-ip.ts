import { isIP } from "node:net";

import type { SimWafInspectedRequest } from "../../evaluate/sim-waf-inspected-request.js";
import { isOneOf } from "../../../../util/type-guard/one-of.js";
import type { SimWafFieldContent } from "../sim-waf-field-content.js";
import type { SimWafFieldReader } from "../sim-waf-field-to-match.js";
import { invalidSimWafRule } from "../sim-waf-rule-refusals.js";

/**
 * Minimal structural WAFv2 ForwardedIPConfig.
 */
export interface SimWafForwardedIpConfigInput {
  readonly HeaderName?: string | undefined;
  readonly FallbackBehavior?: string | undefined;
}

/**
 * Minimal structural WAFv2 IPSetForwardedIPConfig, which also says which of
 * the addresses in the header to read.
 */
export interface SimWafIpSetForwardedIpConfigInput extends SimWafForwardedIpConfigInput {
  readonly Position?: string | undefined;
}

type SimWafForwardedPosition = "FIRST" | "LAST" | "ANY";

/** How many addresses `ANY` reads, counted from the end of the header. */
const mostAddressesRead = 10;

/**
 * Build the reader for the client address a statement decides by.
 *
 * With no configuration that is the address the request came from. With one it
 * is the first address in the header the configuration names.
 */
export function compileSimWafClientAddress(
  config: SimWafForwardedIpConfigInput | undefined,
  ruleName: string,
): SimWafFieldReader {
  return config === undefined
    ? readSourceIp
    : forwardedReader(config, "FIRST", ruleName);
}

/**
 * Build the reader for the addresses an IP set statement compares with its
 * set. This is the one statement that says which addresses in the header to
 * read.
 */
export function compileSimWafIpSetAddresses(
  config: SimWafIpSetForwardedIpConfigInput | undefined,
  ruleName: string,
): SimWafFieldReader {
  if (config === undefined) {
    return readSourceIp;
  }

  const position = config.Position;

  if (!isOneOf(["FIRST", "LAST", "ANY"], position)) {
    invalidSimWafRule(
      ruleName,
      `The forwarded IP position ${String(position)} is FIRST, LAST or ANY`,
    );
  }

  return forwardedReader(config, position, ruleName);
}

function readSourceIp(request: SimWafInspectedRequest): SimWafFieldContent {
  return { outcome: "inspect", candidates: [request.sourceIp] };
}

/**
 * Read the addresses a header carries at one position.
 *
 * The fallback behaviour covers a header with no valid address at the
 * position. A request without the header does not match, whatever the fallback
 * says, and a NotStatement around the statement turns that into a match.
 */
function forwardedReader(
  config: SimWafForwardedIpConfigInput,
  position: SimWafForwardedPosition,
  ruleName: string,
): SimWafFieldReader {
  const headerName = requiredHeaderName(config, ruleName);
  const fallback = requiredFallback(config.FallbackBehavior, ruleName);

  return (request): SimWafFieldContent => {
    const header = request.headers.get(headerName);

    if (header === null) {
      return { outcome: "noMatch" };
    }

    const candidates = addressesAt(header, position).filter(
      (address) => isIP(address) !== 0,
    );

    return candidates.length === 0
      ? { outcome: fallback }
      : { outcome: "inspect", candidates };
  };
}

function addressesAt(
  header: string,
  position: SimWafForwardedPosition,
): readonly string[] {
  const addresses = header.split(",").map((address) => address.trim());

  switch (position) {
    case "FIRST": {
      return addresses.slice(0, 1);
    }
    case "LAST": {
      return addresses.slice(-1);
    }
    case "ANY": {
      return addresses.slice(-mostAddressesRead);
    }
  }
}

function requiredHeaderName(
  config: SimWafForwardedIpConfigInput,
  ruleName: string,
): string {
  if (config.HeaderName === undefined || config.HeaderName === "") {
    invalidSimWafRule(
      ruleName,
      "A forwarded IP configuration needs a HeaderName",
    );
  }

  return config.HeaderName;
}

function requiredFallback(
  fallback: string | undefined,
  ruleName: string,
): "match" | "noMatch" {
  if (!isOneOf(["MATCH", "NO_MATCH"], fallback)) {
    invalidSimWafRule(
      ruleName,
      `The forwarded IP fallback behavior ${String(fallback)} is MATCH or ` +
        `NO_MATCH`,
    );
  }

  return fallback === "MATCH" ? "match" : "noMatch";
}
