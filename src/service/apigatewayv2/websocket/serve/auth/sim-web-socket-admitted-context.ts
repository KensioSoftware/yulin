import type { SimWebSocketAdmission } from "../../connection/sim-web-socket-connection.js";
import type { SimWebSocketRequestContext } from "../sim-web-socket-event.type.js";

/**
 * Add what authorizing a client said about it to the request context of an
 * event.
 */
export function simWebSocketAdmittedContext(
  { authorizer, identity }: SimWebSocketAdmission,
  context: SimWebSocketRequestContext,
): SimWebSocketRequestContext {
  return {
    ...context,
    identity: { ...context.identity, ...identity },
    ...(authorizer !== undefined && {
      authorizer: { ...authorizer },
    }),
  };
}
