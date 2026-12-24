import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";
import {
  SimEventBridgeDeliveryNotPermitted,
  SimEventBridgeTargetNotFound,
} from "../error/sim-event-bridge-delivery.error.js";
import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";

/**
 * The names simulated services give a resource that is not there, such as
 * `ResourceNotFoundException` and `StateMachineDoesNotExist`.
 */
const missingResourceName = /NotFound|DoesNotExist/u;

/**
 * Make the call a rule reaches its target with as a role.
 *
 * The service authorizes the role itself. What it answers a refusal with, and
 * what it answers a missing resource with, becomes the matching delivery
 * failure. EventBridge retries neither.
 */
export async function callAsEventBridgeTargetRole(
  delivery: SimEventBridgeAssumedDelivery,
  call: () => Promise<unknown>,
): Promise<void> {
  const { arn, roleArn } = delivery.request.target;

  try {
    await call();
  } catch (error) {
    if (error instanceof SimIamAccessDenied) {
      throw new SimEventBridgeDeliveryNotPermitted(
        `${String(roleArn)} is not allowed to ${error.action} on ` +
          `${arn.value}. Grant it in a policy on the target's role.`,
      );
    }

    if (error instanceof Error && missingResourceName.test(error.name)) {
      throw new SimEventBridgeTargetNotFound(
        `${arn.value} was not found: ${error.message}`,
      );
    }

    throw error;
  }
}

/**
 * The request options that make a call as a target's role.
 */
export function simEventBridgeCallerOptions(caller: SimAwsCaller | undefined): {
  readonly caller?: SimAwsCaller;
} {
  return caller === undefined ? {} : { caller };
}
