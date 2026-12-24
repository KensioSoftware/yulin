import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  isEventBusInScope,
  parseEventBusArn,
} from "../../bus/sim-event-bus-arn.js";
import { SimEventBusName } from "../../bus/sim-event-bus-name.js";
import {
  SimEventBridgeUnsimulatedInputException,
  SimEventBridgeValidationException,
} from "../../error/sim-event-bridge.error.js";

const arnPrefix = "arn:";

/**
 * Read the bus name out of the name or ARN a request carries.
 *
 * DescribeEventBus and a PutEvents entry both take either form, so both arrive
 * here. A value that is not an ARN is read as a name and validated as one.
 *
 * An ARN naming another Account or Region is refused. PutEvents sends an event
 * to one before it gets here, and no other operation reaches out of its own
 * scope in this simulation.
 */
export function simEventBridgeRequestBusName(
  value: string | undefined,
  scope: SimAwsAccountRegionScope,
): SimEventBusName {
  if (value === undefined || value === "") {
    return SimEventBusName.default();
  }

  if (!value.startsWith(arnPrefix)) {
    return SimEventBusName.of(value);
  }

  return busNameFromArn(value, scope);
}

/**
 * Read the bus name out of an ARN, refusing one this scope cannot reach.
 */
function busNameFromArn(
  value: string,
  scope: SimAwsAccountRegionScope,
): SimEventBusName {
  const parts = parseEventBusArn(value);

  if (parts === undefined) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: ${value} is not an event bus ARN, which is ` +
        `arn:aws:events:<region>:<account-id>:event-bus/<name>`,
    );
  }

  if (!isEventBusInScope(parts, scope)) {
    throw new SimEventBridgeUnsimulatedInputException(
      `${value} names Account ${parts.accountId} in ${parts.regionName}, and ` +
        `this simulated EventBridge is Account ${scope.accountId} in ` +
        `${scope.regionName}. Only PutEvents through SimAws and a rule's ` +
        `target reach a bus in another Account or Region.`,
    );
  }

  return SimEventBusName.of(parts.name);
}
