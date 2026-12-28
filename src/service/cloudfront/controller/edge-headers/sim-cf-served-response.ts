import type { SimCloudFrontDistribution } from "../../distribution/sim-cloudfront-distribution.js";
import { simCfRequestIdHeaderName } from "./sim-cf-request-id.js";
import type { SimCfViewer } from "./sim-cf-viewer.js";
import { addSimCfVia } from "./sim-cf-via.js";

/**
 * The response with the two headers CloudFront writes on everything it
 * answers, whatever produced the answer.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
 */
export function simCfServedResponse(
  response: Response,
  distribution: SimCloudFrontDistribution,
  viewer: SimCfViewer,
): Response {
  const headers = new Headers(response.headers);

  addSimCfVia(headers, distribution);
  headers.set(simCfRequestIdHeaderName, viewer.requestId);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
