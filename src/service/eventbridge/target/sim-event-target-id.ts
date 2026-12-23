import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";

/**
 * Real EventBridge allows alphanumerics, full stops, hyphens and underscores,
 * up to 64 characters, for a target id.
 */
const targetIdPattern = /^[.\-_A-Za-z0-9]{1,64}$/;

/**
 * Read the id a target has to carry.
 */
export function simEventTargetId(id: string | undefined): string {
  if (id === undefined || id === "") {
    throw new SimEventBridgeValidationException(
      "Invalid parameter: Target Id is required",
    );
  }

  if (!targetIdPattern.test(id)) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Target Id Reason: '${id}' is not a valid target ` +
        `id. Target ids are made up of only letters, numbers, full stops, ` +
        `hyphens and underscores, and are between 1 and 64 characters long.`,
    );
  }

  return id;
}
