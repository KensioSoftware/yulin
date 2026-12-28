import type {
  SimCfForwardedCookieBehavior,
  SimCfForwardedHeaderBehavior,
} from "./sim-cf-origin-request-forwarding.js";

/**
 * Whether a header behaviour carries one header name.
 *
 * `allViewerAndWhitelistCloudFront` carries every viewer header, and its list
 * names CloudFront's own headers. Those are on the request by the time it
 * reaches here, and travel with the rest.
 */
export function policyForwardsHeader(
  behavior: SimCfForwardedHeaderBehavior,
  headers: readonly string[],
  name: string,
): boolean {
  switch (behavior) {
    case "allViewer":
    case "allViewerAndWhitelistCloudFront": {
      return true;
    }
    case "whitelist": {
      return namesHeader(headers, name);
    }
    case "allExcept": {
      return !namesHeader(headers, name);
    }
    case "none": {
      return false;
    }
  }
}

/**
 * Whether a cookie or query string behaviour carries one name.
 *
 * The cookie behaviours and the query string behaviours are the same four
 * values in both kinds of policy, so one function reads all of them.
 */
export function behaviorNames(
  behavior: SimCfForwardedCookieBehavior,
  listed: readonly string[],
  name: string,
): boolean {
  switch (behavior) {
    case "all": {
      return true;
    }
    case "whitelist": {
      return listed.includes(name);
    }
    case "allExcept": {
      return !listed.includes(name);
    }
    case "none": {
      return false;
    }
  }
}

/**
 * Whether a list of header names holds one, whatever case either was written
 * in.
 */
export function namesHeader(headers: readonly string[], name: string): boolean {
  return headers.some((header) => header.toLowerCase() === name.toLowerCase());
}
