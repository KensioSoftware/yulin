import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimSsmParameterEvents } from "../../event/sim-ssm-parameter-events.js";
import type { SimSsmParameter } from "../sim-ssm-parameter.js";
import type { SimSsmParameterStore } from "../sim-ssm-parameter-store.js";
import type { SimSsmParameterVersion } from "../sim-ssm-parameter-version.js";
import type { SimSsmParameterPolicy } from "./sim-ssm-parameter-policy.js";

interface SimSsmParameterPolicyScheduleProperties {
  readonly parameters: SimSsmParameterStore;
  readonly events: SimSsmParameterEvents;
  readonly background: BackgroundScheduler;
}

/**
 * Runs parameter policies on the simulation's clock.
 */
export class SimSsmParameterPolicySchedule {
  private readonly parameters: SimSsmParameterStore;
  private readonly events: SimSsmParameterEvents;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimSsmParameterPolicyScheduleProperties) {
    this.parameters = properties.parameters;
    this.events = properties.events;
    this.background = properties.background;
  }

  /**
   * Schedule the policies of a version just written.
   *
   * A policy due already acts at once.
   */
  start(parameter: SimSsmParameter, version: SimSsmParameterVersion): void {
    const expiration = version.policies.find(
      (policy) => policy.type === "Expiration",
    );

    for (const policy of version.policies) {
      const due = policy.dueAt(version.lastModifiedDate, expiration);

      if (due !== undefined) {
        this.background.scheduleAt(due, (): Promise<void> => {
          this.act(parameter, version, policy);

          return Promise.resolve();
        });
      }
    }
  }

  /**
   * Take a policy's action, unless the parameter has moved on.
   *
   * A later version schedules its own policies. A deleted parameter has none,
   * and neither does a new one that took its name.
   */
  private act(
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
    policy: SimSsmParameterPolicy,
  ): void {
    if (
      this.parameters.find(parameter.name.value) !== parameter ||
      parameter.currentVersion !== version
    ) {
      return;
    }

    policy.status = "Finished";

    if (policy.type === "Expiration") {
      this.parameters.remove(parameter);
    }

    this.events.policyActed(parameter, policy.type);
  }
}
