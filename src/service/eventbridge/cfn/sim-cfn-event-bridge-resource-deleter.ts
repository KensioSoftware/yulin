import type { SimCfnResource } from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnResourceCallerOptions } from "../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimEventBridge } from "../sim-event-bridge.js";
import { SimCfnEventBusProperties } from "./bus/sim-cfn-event-bus-properties.js";
import { SimCfnEventBusPolicies } from "./bus/sim-cfn-event-bus-policy.js";
import { SimCfnEventRuleProperties } from "./rule/sim-cfn-event-rule-properties.js";

interface SimCfnEventBridgeResourceDeleterProperties {
  readonly eventBridge: SimEventBridge;
}

/**
 * Deletes the simulated EventBridge resources a CloudFormation Stack created.
 *
 * A teardown reaches Resources in dependency order, and a rule is gone before
 * the bus it is on. A bus that something outside the Stack added a rule to
 * fails to delete, as it does on AWS.
 */
export class SimCfnEventBridgeResourceDeleter {
  private readonly eventBridge: SimEventBridge;
  private readonly busPolicies: SimCfnEventBusPolicies;

  constructor(properties: SimCfnEventBridgeResourceDeleterProperties) {
    this.eventBridge = properties.eventBridge;
    this.busPolicies = new SimCfnEventBusPolicies(properties.eventBridge);
  }

  /**
   * Delete one simulated EventBridge Resource.
   */
  async delete(
    resourceTypeName: string,
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    switch (resourceTypeName) {
      case "EventBus": {
        await this.deleteBus(resource, properties, options);
        return;
      }
      case "EventBusPolicy": {
        await this.busPolicies.delete(resource, properties, options);
        return;
      }
      case "Rule": {
        await this.deleteRule(resource, properties, options);
        return;
      }
      default: {
        throw new Error(
          `Unsupported sim EventBridge CloudFormation Resource ${
            resourceTypeName
          }`,
        );
      }
    }
  }

  /**
   * Delete the bus a Resource created.
   */
  private async deleteBus(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const name = new SimCfnEventBusProperties({
      resource,
      properties,
    }).name();

    await this.eventBridge.deleteEventBus({ input: { Name: name } }, options);
  }

  /**
   * Delete the rule a Resource created, taking its targets off it first.
   */
  private async deleteRule(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const ruleProperties = new SimCfnEventRuleProperties({
      resource,
      properties,
    });

    const name = ruleProperties.name();
    const busName = ruleProperties.busName();
    const targets = this.eventBridge.ruleTargets(name, busName);

    if (targets.length > 0) {
      const Ids = targets.map(({ id }) => id);

      await this.eventBridge.removeTargets(
        { input: { Rule: name, EventBusName: busName, Ids } },
        options,
      );
    }

    await this.eventBridge.deleteRule(
      { input: { Name: name, EventBusName: busName } },
      options,
    );
  }
}
