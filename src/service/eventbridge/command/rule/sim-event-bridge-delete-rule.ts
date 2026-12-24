import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type { SimEventRuleStore } from "../../rule/sim-event-rule-store.js";
import type { SimEventTargetStore } from "../../target/sim-event-target-store.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";
import type {
  SimDeleteRuleCommand,
  SimDeleteRuleCommandOutput,
} from "./rule.command.js";
import type { SimEventBridgeRuleAccess } from "./sim-event-bridge-rule-access.js";

interface SimEventBridgeDeleteRuleProperties {
  readonly rules: SimEventRuleStore;
  readonly targets: SimEventTargetStore;
  readonly access: SimEventBridgeRuleAccess;
}

/**
 * The DeleteRule command.
 *
 * Deleting a rule that is not there succeeds, as real EventBridge documents no
 * not-found error for it.
 *
 * A rule with targets is refused. `Force` makes no difference to that, since
 * EventBridge only reads it for a rule an AWS service manages.
 */
export class SimEventBridgeDeleteRule {
  private readonly rules: SimEventRuleStore;
  private readonly targets: SimEventTargetStore;
  private readonly access: SimEventBridgeRuleAccess;

  constructor(properties: SimEventBridgeDeleteRuleProperties) {
    this.rules = properties.rules;
    this.targets = properties.targets;
    this.access = properties.access;
  }

  /**
   * Delete a rule.
   */
  handle(
    command: SimDeleteRuleCommand,
    options?: SimEventBridgeRequestOptions,
  ): SimDeleteRuleCommandOutput {
    const rule = this.access.find("events:DeleteRule", command.input, options);

    if (rule === undefined) {
      return { $metadata: {} };
    }

    if (this.targets.forRule(rule.busName.value, rule.name.value).length > 0) {
      throw new SimEventBridgeValidationException(
        `Rule ${rule.name.value} can't be deleted since it has targets. ` +
          "Remove them with RemoveTargets first.",
      );
    }

    this.rules.remove(rule);

    return { $metadata: {} };
  }
}
