import { AsyncLocalStorage } from "node:async_hooks";

/**
 * How many HTTP proxy integrations one request may pass through. AWS
 * publishes no such limit. An integration there times out after 30 seconds at
 * most.
 */
const maximumDepth = 10;

/**
 * How many HTTP proxy integrations the current request is already inside.
 *
 * Each hop has its own SimAwsHttp and controllers, and a forwarded request
 * carries no control headers. The async context is what the hops share.
 */
const depth = new AsyncLocalStorage<number>();

/**
 * Forward a request one integration deeper, or throw once a request has been
 * through so many that its integrations must be calling each other in a loop.
 */
export async function forwardSimHttpApiRequestDeeper(
  forward: () => Promise<Response>,
): Promise<Response> {
  const current = depth.getStore() ?? 0;

  if (current >= maximumDepth) {
    throw new Error(
      `The request has been through ${maximumDepth} HTTP_PROXY integrations, ` +
        `and is taken to be in a loop`,
    );
  }

  return await depth.run(current + 1, forward);
}
