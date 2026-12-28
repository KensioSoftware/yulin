import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";
import {
  simCfBehaviorForwardedToOrigin,
  type SimCfBehaviorPolicyRegistries,
} from "../../origin-request-policy/sim-cf-behavior-forwarded.js";
import { simCfViewerHeaders } from "./sim-cf-viewer-headers.js";
import type { SimCfViewer } from "./sim-cf-viewer.js";

/**
 * The viewer's request with the `CloudFront-` headers the Behavior's policies
 * name.
 *
 * CloudFront writes its own value over one the viewer sent. A location header
 * is one this simulation has no value for, and what the request carries is
 * kept. That is how a test states the country a viewer is in.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/adding-cloudfront-headers.html
 */
export function simCfDescribedRequest(
  request: Request,
  behaviour: SimCloudFrontBehavior,
  policies: SimCfBehaviorPolicyRegistries,
  viewer: SimCfViewer,
): Request {
  const forwarded = simCfBehaviorForwardedToOrigin(
    behaviour,
    request.method,
    policies,
  );
  const named = Object.entries(
    simCfViewerHeaders(request, behaviour, viewer),
  ).filter(([name]) => forwarded.namesHeader(name));

  if (named.length === 0) {
    return request;
  }

  const headers = new Headers(request.headers);

  for (const [name, value] of named) {
    headers.set(name, value);
  }

  return new Request(request, { headers });
}
