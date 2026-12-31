import type { BackgroundScheduler } from "../../../util/background/background.js";
import { jsonStringify } from "../../../util/type-guard/json.js";
import type { SimSsmPolicyType } from "../parameter/policy/sim-ssm-parameter-policy.js";
import type { SimSsmParameter } from "../parameter/sim-ssm-parameter.js";
import type { SimSsmEventBus } from "./sim-ssm-event-bus.js";

/**
 * What a `Parameter Store Change` event says happened.
 */
export type SimSsmParameterOperation =
  | "Create"
  | "Update"
  | "Delete"
  | "LabelParameterVersion";

const ssmServicePrincipal = "ssm.amazonaws.com";

interface SimSsmParameterEventsProperties {
  readonly background: BackgroundScheduler;

  /**
   * Finds the event bus when there is an event to deliver. Reaching another
   * service while this one is being constructed is a cycle. A standalone
   * SimSsm has no bus and its events go nowhere.
   */
  readonly eventBridge: (() => SimSsmEventBus) | undefined;
}

/**
 * Puts Parameter Store's events on the default event bus of its Account and
 * Region.
 *
 * The details hold the fields AWS documents, and those alone.
 *
 * https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-cwe.html
 */
export class SimSsmParameterEvents {
  private readonly background: BackgroundScheduler;
  private readonly eventBridge: (() => SimSsmEventBus) | undefined;

  constructor(properties: SimSsmParameterEventsProperties) {
    this.background = properties.background;
    this.eventBridge = properties.eventBridge;
  }

  /**
   * Report that a parameter was created, updated, labelled or deleted.
   */
  changed(
    parameter: SimSsmParameter,
    operation: SimSsmParameterOperation,
  ): void {
    this.put(parameter, "Parameter Store Change", {
      operation,
      name: parameter.name.value,
      type: parameter.type.value,
      description: parameter.currentVersion.description,
    });
  }

  /**
   * Report that a parameter policy took its action.
   */
  policyActed(parameter: SimSsmParameter, policyType: SimSsmPolicyType): void {
    this.put(parameter, "Parameter Store Policy Action", {
      "parameter-name": parameter.name.value,
      "policy-type": policyType,
    });
  }

  /**
   * Deliver an event in the background.
   *
   * Systems Manager is the caller. The principal that wrote the parameter has
   * no need of `events:PutEvents`.
   */
  private put(
    parameter: SimSsmParameter,
    detailType: string,
    detail: Readonly<Record<string, string | undefined>>,
  ): void {
    const { eventBridge } = this;

    if (eventBridge === undefined) {
      return;
    }

    const entry = {
      Source: "aws.ssm",
      DetailType: detailType,
      Time: this.background.now(),
      Resources: [parameter.arn.value],
      Detail: jsonStringify(detail),
    };

    this.background.schedule(async () => {
      await eventBridge().putEvents(
        { input: { Entries: [entry] } },
        { caller: { kind: "service", service: ssmServicePrincipal } },
      );
    });
  }
}
