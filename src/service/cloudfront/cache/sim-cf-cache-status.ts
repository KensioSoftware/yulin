/**
 * What CloudFront tells the viewer about the cache that answered.
 *
 * `X-Cache` says whether the Distribution held the object, and `Age` says how
 * long it has held it. Both go on ahead of the Behavior's response headers
 * policy and the viewer-response event. A policy can take either off, and a
 * viewer-response function sees them.
 *
 * A response an edge function generated ahead of the cache says so too. One a
 * web ACL blocked carries no `X-Cache` at all.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
 */
const xCacheHeaderName = "x-cache";

/**
 * The header a hit carries its age in, in seconds.
 */
export const simCfAgeHeaderName = "age";

/**
 * What answered a request, by the name CloudFront gives it.
 *
 * `RefreshHit` is an expired object the Origin said had not changed. `Error`
 * is an answer with an Origin error behind it, whether the cache held the
 * error or the Origin has just given it. The last two are a response an edge
 * function generated.
 */
export type SimCfCacheStatus =
  | "Hit"
  | "Miss"
  | "RefreshHit"
  | "Error"
  | "FunctionGeneratedResponse"
  | "LambdaGeneratedResponse";

/**
 * The response with `X-Cache` saying what answered it.
 *
 * An `X-Cache` an Origin sent is replaced, the way CloudFront replaces one.
 */
export function simCfCacheStatusResponse(
  response: Response,
  status: SimCfCacheStatus,
): Response {
  const headers = new Headers(response.headers);

  headers.set(xCacheHeaderName, `${status} from cloudfront`);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * How long an entry stored at one instant has been held at another, in whole
 * seconds.
 *
 * Both instants come off the simulation's clock. A test reaches any age it
 * wants by advancing simulated time. A clock wound backwards would give a
 * negative age, and HTTP has no such thing, so zero is the floor.
 */
export function simCfCacheAgeSec(storedAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - storedAt.getTime()) / 1000));
}
