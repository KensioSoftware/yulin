import { simAwsRequestHostname } from "../../../serve/http/url/sim-aws-request-hostname.js";
import { simElbV2QueryParameters } from "../request/sim-elbv2-query-parameters.js";

interface SimElbV2ProxiedRequest {
  readonly request: Request;
  /** The port the listener taking the request answers on. */
  readonly port: number;
  /** The protocol that listener speaks, lowercased for the header. */
  readonly protocol: string;
  readonly traceId: string;
  readonly sourceIp: string;
}

/**
 * Reads the parts of an HTTP request an ALB invocation event delivers in its
 * own fields.
 *
 * Keeping this separate leaves the event builder to assemble the event from
 * parts, without also owning the header and query conventions, which are ELB's
 * own rather than either API Gateway payload format's.
 */
export class SimElbV2RequestParts {
  /**
   * Collect request headers, which an ALB event delivers as single lowercased
   * values.
   *
   * Cookies stay in the `cookie` header they arrived in, unlike payload format
   * 2.0, which lifts them into a field of their own. The four headers ELB adds
   * are set rather than merged: ELB terminates the connection itself and
   * writes them before the target sees them, so whatever a client sent under
   * those names does not survive.
   */
  headers(proxied: SimElbV2ProxiedRequest): Record<string, string> {
    // Fetch API header names are already lowercased, which is the case an ALB
    // event delivers them in.
    const headers = new Map<string, string>();
    proxied.request.headers.forEach((value, name) => {
      headers.set(name, value);
    });

    // The host name the request named on real AWS, which is the load balancer's
    // own DNS name or whatever Route53 name resolved to it, rather than the
    // localhost one a served request arrived at.
    headers.set("host", simAwsRequestHostname(proxied.request));
    headers.set("x-amzn-trace-id", proxied.traceId);
    headers.set("x-forwarded-for", this.forwardedFor(headers, proxied));
    headers.set("x-forwarded-port", String(proxied.port));
    headers.set("x-forwarded-proto", proxied.protocol.toLowerCase());

    return Object.fromEntries(headers);
  }

  /**
   * Collect query string parameters, keeping the last value of a repeated key.
   *
   * The last-value rule is ELB's, and it is what the multi-value headers target
   * group attribute exists to turn off. API Gateway joins repeated values with
   * commas instead.
   */
  queryStringParameters(url: URL): Record<string, string> {
    return Object.fromEntries(
      simElbV2QueryParameters(url).map(({ key, value }) => [key, value]),
    );
  }

  /**
   * Collect query string parameters, keeping every value of a repeated key in
   * the order the client sent them.
   */
  multiValueQueryStringParameters(url: URL): Record<string, string[]> {
    const parameters = new Map<string, string[]>();

    for (const { key, value } of simElbV2QueryParameters(url)) {
      parameters.set(key, [...(parameters.get(key) ?? []), value]);
    }

    return Object.fromEntries(parameters);
  }

  /**
   * The `x-forwarded-for` header the target sees.
   *
   * Real ELB appends the client's address to whatever the request already
   * carried, which is what makes the header a chain of proxies rather than one
   * address. The other forwarding headers are overwritten, because those
   * describe the connection this load balancer terminated.
   */
  private forwardedFor(
    headers: ReadonlyMap<string, string>,
    proxied: SimElbV2ProxiedRequest,
  ): string {
    const forwarded = headers.get("x-forwarded-for");

    if (forwarded === undefined || forwarded === "") {
      return proxied.sourceIp;
    }

    return `${forwarded}, ${proxied.sourceIp}`;
  }
}
