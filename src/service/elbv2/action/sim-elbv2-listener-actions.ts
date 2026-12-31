import { SimElbV2InvalidLoadBalancerActionException } from "../error/sim-elbv2.error.js";
import type { SimElbV2Action } from "./sim-elbv2-action.js";

/**
 * Refuse actions that a listener of one protocol cannot hold.
 *
 * An HTTPS listener cannot redirect to HTTP. A redirect naming no protocol
 * keeps the listener's own, so only one naming HTTP is refused.
 */
export function requireSimElbV2ListenerActions(
  protocol: string,
  actions: readonly SimElbV2Action[],
): void {
  const downgrades = actions.some(
    (action) => action.redirect?.Protocol === "HTTP",
  );

  if (protocol === "HTTPS" && downgrades) {
    throw new SimElbV2InvalidLoadBalancerActionException(
      "A redirect action on an HTTPS listener cannot redirect to HTTP",
    );
  }
}
