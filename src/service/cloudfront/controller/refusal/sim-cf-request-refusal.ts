import type { SimCloudFrontBehavior } from "../../behaviour/sim-cloud-front-behavior.js";

/**
 * The 403 for a request to a Distribution that is disabled.
 */
export function simCfDisabledResponse(): Response {
  return refusal("The distribution is disabled.");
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
        "This distribution is not configured to allow the HTTP request " +
          "method that was used for this request. The distribution supports " +
          "only cachable requests.",
      );
}

/**
 * The page CloudFront answers with where it refuses a request itself.
 */
function refusal(reason: string): Response {
  return new Response(
    "<HTML><HEAD><TITLE>ERROR: The request could not be satisfied</TITLE>" +
      "</HEAD><BODY><H1>403 ERROR</H1>" +
      `<H2>The request could not be satisfied.</H2>${reason}</BODY></HTML>`,
    {
      status: 403,
      headers: {
        "content-type": "text/html",
        server: "CloudFront",
        "x-cache": "Error from cloudfront",
      },
    },
  );
}
