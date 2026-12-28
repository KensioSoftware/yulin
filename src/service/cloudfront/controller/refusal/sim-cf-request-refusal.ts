import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";

/**
 * The 404 for a request whose host is no Distribution's.
 */
export function simCfNoDistributionResponse(): Response {
  return new Response("Suitable sim CloudFront Distribution not found", {
    status: 404,
  });
}

/**
 * The 403 for a request to a Distribution that is disabled.
 */
export function simCfDisabledResponse(request: Request): Response {
  return refusal(request, "The distribution is disabled.");
}

/**
 * The 403 for a request whose method the Behavior does not allow, or none
 * where it does.
 *
 * `AllowedMethods` is GET and HEAD unless the Behavior widens it. A browser's
 * CORS preflight is an OPTIONS request, and is refused with the rest.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html
 */
export function simCfMethodRefusal(
  request: Request,
  behaviour: SimCloudFrontBehavior,
): Response | undefined {
  return behaviour.allowedMethods.has(request.method)
    ? undefined
    : refusal(
        request,
        "This distribution is not configured to allow the HTTP request " +
          "method that was used for this request. The distribution supports " +
          "only cachable requests.",
      );
}

/**
 * The page CloudFront answers with where it refuses a request itself. A HEAD
 * request gets the status and headers alone.
 */
function refusal(request: Request, reason: string): Response {
  const page =
    "<HTML><HEAD><TITLE>ERROR: The request could not be satisfied</TITLE>" +
    "</HEAD><BODY><H1>403 ERROR</H1>" +
    `<H2>The request could not be satisfied.</H2>${reason}</BODY></HTML>`;

  return new Response(request.method === "HEAD" ? null : page, {
    status: 403,
    headers: {
      "content-type": "text/html",
      server: "CloudFront",
      "x-cache": "Error from cloudfront",
    },
  });
}
