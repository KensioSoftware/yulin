import { SimPayload1ResponseBuilder } from "../../../../serve/payload-1/sim-payload-1-response-builder.js";
import { isSimWebSocketMessageTooLarge } from "../connection/sim-web-socket-message-size.js";
import type { SimWebSocketRoute } from "../route/sim-web-socket-route.js";
import type { SimWebSocketInvocation } from "./sim-web-socket-integration-invocation.js";

/**
 * What a route sends the client whose message it handled. A route that
 * replied may have had nothing to send.
 */
export type SimWebSocketRouteReply =
  | { readonly kind: "replied"; readonly body?: string }
  | { readonly kind: "failed" };

/**
 * Read a route's reply out of what its integration answered.
 *
 * A one-way route sends nothing back. A two-way route sends the `body` its
 * function returned, whatever the status code beside it.
 *
 * AWS documents that much for a Lambda proxy integration. A result with no
 * status code, or with a body that is not a string, is inferred to fail as it
 * does behind the other proxy integrations. A body over the message size limit
 * is inferred to fail too. A result with no body is inferred
 * to send nothing.
 */
export function simWebSocketRouteReply(
  route: SimWebSocketRoute,
  invocation: SimWebSocketInvocation,
): SimWebSocketRouteReply {
  if (invocation.kind !== "answered") {
    return { kind: "failed" };
  }

  if (route.response === undefined) {
    return { kind: "replied" };
  }

  const { result } = invocation;

  if (!new SimPayload1ResponseBuilder().isStructuredResult(result)) {
    return { kind: "failed" };
  }

  // The handler wrote the result, and its body can be anything.
  const body: unknown = result.body;

  if ([undefined, null, ""].includes(body as string)) {
    return { kind: "replied" };
  }

  return typeof body === "string" && !isSimWebSocketMessageTooLarge(body)
    ? { kind: "replied", body }
    : { kind: "failed" };
}
