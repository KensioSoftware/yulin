import { randomUUID } from "node:crypto";
import { isIP } from "node:net";

import { simAwsProxiedSourceIp } from "../../../serve/http/sim-aws-proxied-connection.js";
import { simAwsRequestHostname } from "../../../serve/http/url/sim-aws-request-hostname.js";
import { SimWafDeclarationError } from "../error/sim-wafv2.error.js";
import { simWafBodyInspectionLimitBytes } from "../web-acl/sim-waf-association-config.js";
import { SimWafRequestLabels } from "./sim-waf-request-labels.js";

/**
 * The parts of an HTTP request a web ACL's rules are matched against.
 *
 * A rule reads the request rather than anything about the resource it reached,
 * so this is everything the simulated field-to-match kinds need and nothing
 * else. It is what the CloudFront, API Gateway and Cognito serving paths hand
 * to a web ACL once they are associated with one.
 */
export interface SimWafInspectedRequest {
  /** The identifier WAF gave the request. */
  readonly requestId: string;

  /** The request method, upper case, as WAF reports it. */
  readonly method: string;

  /** The path of the request URL, which is not its query string. */
  readonly uriPath: string;

  /** The query string with no leading `?`, undecoded. */
  readonly queryString: string;

  /**
   * The fragment of the request URL with no leading `#`, which is empty for
   * nearly every request. Browsers and HTTP clients do not send theirs.
   */
  readonly uriFragment: string;

  readonly headers: Headers;

  /**
   * The AWS-facing hostname the request was addressed to, which is the Host
   * header with the Yulin-local suffix taken off it.
   */
  readonly host: string;

  /**
   * The client address the request came from, which is what the IP-based
   * rules read.
   *
   * Nothing reaches this simulation over a public network, so this is
   * `127.0.0.1` unless the request said otherwise with `x-sim-aws-source-ip`.
   */
  readonly sourceIp: string;

  /** The request body, or nothing when the request carried none. */
  readonly body: Uint8Array | undefined;

  /**
   * How many bytes of the body a rule inspecting it reads.
   *
   * This travels with the request because it belongs to the resource the
   * request reached rather than to the rule. A rule is compiled once, when the
   * web ACL is written, and the same compiled rule then runs in front of a
   * distribution and a REST API stage with a different limit for each.
   */
  readonly bodyInspectionLimitBytes: number;

  /** The labels the rules that have run so far added to this request. */
  readonly labels: SimWafRequestLabels;
}

/**
 * Read the parts of an HTTP request that a web ACL inspects.
 *
 * The body is passed in rather than read here because a request body is a
 * stream that cannot be consumed twice, and everything that serves a request in
 * this simulator has already buffered it by the time WAF gets a look.
 *
 * The hostname is the one the request would have used against real AWS. A
 * simulated endpoint is served under `*.sim-aws.localhost`, and a rule reading
 * the raw Host header would see that suffix on every request that reached
 * anything at all.
 *
 * The body inspection limit defaults to the 16 KB every resource type this
 * simulation protects reads by default. A web ACL raising it with
 * `AssociationConfig` passes the raised figure in.
 *
 * The client address defaults to loopback, which is where a request comes from
 * when it states no other address.
 */
export function simWafInspectedRequest(
  request: Request,
  body?: Uint8Array,
  bodyInspectionLimitBytes: number = simWafBodyInspectionLimitBytes,
  sourceIp: string = simAwsProxiedSourceIp,
): SimWafInspectedRequest {
  if (isIP(sourceIp) === 0) {
    throw new SimWafDeclarationError(
      `A request's source address must be one IPv4 or IPv6 address, and ` +
        `${sourceIp} is neither`,
    );
  }

  const url = new URL(request.url);

  return {
    requestId: randomUUID(),
    method: request.method,
    // The pathname excludes the query string and keeps its percent encoding,
    // which is the value real WAF compares a `UriPath` rule against. Decoding
    // it is what the URL_DECODE text transformation is for.
    uriPath: url.pathname,
    queryString: url.search.replace(/^\?/u, ""),
    uriFragment: url.hash.replace(/^#/u, ""),
    headers: request.headers,
    host: simAwsRequestHostname(request),
    sourceIp,
    body,
    bodyInspectionLimitBytes,
    labels: new SimWafRequestLabels(),
  };
}
