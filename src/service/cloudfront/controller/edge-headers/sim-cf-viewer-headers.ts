import { isIPv6 } from "node:net";

import { isSimAwsLocalRequest } from "../../../../serve/http/url/sim-aws-request-hostname.js";
import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";
import type { SimCfViewer } from "./sim-cf-viewer.js";
import { simCfViewerDeviceHeaders } from "./sim-cf-viewer-device.js";

/**
 * The source port a viewer is reported on. A request here arrives over no
 * connection of its own to read one from.
 */
const viewerPort = 49_152;

/**
 * The headers CloudFront can work out about a viewer, by lower-case name.
 *
 * The location headers are left out. They come from a database of addresses
 * this simulation does not have.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/adding-cloudfront-headers.html
 */
export function simCfViewerHeaders(
  request: Request,
  behaviour: SimCloudFrontBehavior,
  viewer: SimCfViewer,
): Record<string, string> {
  const ip = isIPv6(viewer.ip) ? `[${viewer.ip}]` : viewer.ip;

  return {
    ...simCfViewerDeviceHeaders(request.headers.get("user-agent") ?? ""),
    "cloudfront-forwarded-proto": viewerProtocol(request, behaviour),
    "cloudfront-viewer-address": `${ip}:${viewerPort}`,
    "cloudfront-viewer-http-version": "1.1",
  };
}

/**
 * The protocol the viewer would use against CloudFront.
 *
 * A Distribution served on localhost is reached over plain HTTP. A Behavior
 * that takes viewers over HTTPS alone would only ever have seen one over HTTPS.
 */
function viewerProtocol(
  request: Request,
  { viewerProtocolPolicy }: SimCloudFrontBehavior,
): string {
  const isHttpsOnly =
    viewerProtocolPolicy === "https-only" ||
    viewerProtocolPolicy === "redirect-to-https";

  return isHttpsOnly && isSimAwsLocalRequest(request)
    ? "https"
    : new URL(request.url).protocol.replace(":", "");
}
