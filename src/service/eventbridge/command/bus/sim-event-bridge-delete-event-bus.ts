import { SimEventBusName } from "../../bus/sim-event-bus-name.js";
import type { SimEventBusStore } from "../../bus/sim-event-bus-store.js";
import type { SimEventRuleStore } from "../../rule/sim-event-rule-store.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";
import type { SimEventBridgeBusAccess } from "./sim-event-bridge-bus-access.js";
import type {
  SimDeleteEventBusCommand,
  SimDeleteEventBusCommandOutput,
} from "./bus.command.js";

interface SimEventBridgeDeleteEventBusProperties {
  readonly buses: SimEventBusStore;
  readonly rules: SimEventRuleStore;
  readonly access: SimEventBridgeBusAccess;
}

/**
 * The DeleteEventBus command.
 *
 * The default bus cannot be deleted, and neither can a bus with rules on it. Deleting a bus that is not there succeeds, because EventBridge documents
 * no not-found error for this operation, so a teardown that runs twice is
 * safe.
 *
 * The name is taken as a name rather than as an ARN, unlike DescribeEventBus:
 * the API's own pattern for this operation admits no ARN form.
 */
export class SimEventBridgeDeleteEventBus {
  private readonly buses: SimEventBusStore;
  private readonly rules: SimEventRuleStore;
  private readonly access: SimEventBridgeBusAccess;

  constructor(properties: SimEventBridgeDeleteEventBusProperties) {
    this.buses = properties.buses;
    this.rules = properties.rules;
    this.access = properties.access;
  }

  /**
   * Delete a custom event bus.
   *
   * The name frees at once, so it can be reused straight away.
   *
   * The caller is authorized before the default bus is refused, because IAM
   * decides a request on real AWS before the operation's own rules do. A
   * caller with no permission is told that rather than told which bus it may
   * not delete.
   */
  handle(
    command: SimDeleteEventBusCommand,
    options?: SimEventBridgeRequestOptions,
  ): SimDeleteEventBusCommandOutput {
    const name = SimEventBusName.required(command.input.Name, "Name");
    const bus = this.access.find("events:DeleteEventBus", name, options);

    if (name.isDefault) {
      throw new SimEventBridgeValidationException(
        "Cannot delete event bus default.",
      );
    }

    if (bus !== undefined) {
      if (this.rules.forBus(bus.name.value).length > 0) {
        throw new SimEventBridgeValidationException(
          `Event bus ${bus.name.value} can't be deleted since it has rules. ` +
            "Delete them with DeleteRule first.",
        );
      }

      this.buses.remove(bus);
    }

    return { $metadata: {} };
  }
}
