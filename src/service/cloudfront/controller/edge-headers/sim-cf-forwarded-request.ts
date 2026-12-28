import { simAwsProxiedSourceIp } from "../../../../serve/http/sim-aws-proxied-connection.js";
import type { SimCloudFrontDistribution } from "../../distribution/sim-cloudfront-distribution.js";
import { simCfRequestIdHeaderName } from "./sim-cf-request-id.js";
import { addSimCfVia } from "./sim-cf-via.js";
import type { SimCfViewer } from "./sim-cf-viewer.js";

/**
 * The viewer's request with the headers CloudFront writes on every request it
 * passes on, whatever the Behavior's policies name.
 *
 * The viewer's address goes on the end of an `X-Forwarded-For` the viewer sent.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
 */
export function simCfForwardedRequest(
  request: Request,
  distribution: SimCloudFrontDistribution,
  viewer: SimCfViewer,
): Request {
  const headers = new Headers(request.headers);

  headers.append("x-forwarded-for", viewer.ip);
  headers.set(simCfRequestIdHeaderName, viewer.requestId);
  addSimCfVia(headers, distribution);

  return new Request(request, { headers });
}

/**
 * The viewer's address, read back off a request CloudFront has passed on.
 */
export function simCfForwardedViewerIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",");

  return forwarded?.at(-1)?.trim() ?? simAwsProxiedSourceIp;
}
