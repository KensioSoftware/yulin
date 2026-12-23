import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { simEventBusPolicyStatements } from "../../bus/sim-event-bus-policy.js";
import type { SimEventBridge } from "../../sim-event-bridge.js";
import { simCfnEventBridgeResourceCreation } from "../sim-cfn-event-bridge-resource-error.js";
import {
  simCfnEventBusPermission,
  type SimCfnEventBusPolicyStatement,
  simCfnEventBusPolicyStatement,
} from "./sim-cfn-event-bus-permission.js";
import { eventBusPolicyResourceType } from "../sim-cfn-event-bridge-resource-types.js";

/**
 * Creates and deletes AWS::Events::EventBusPolicy Resources.
 *
 * Each Resource is one statement of its bus's policy. Several of them build up
 * one policy, and each takes only its own statement away.
 */
export class SimCfnEventBusPolicies {
  private readonly eventBridge: SimEventBridge;

  constructor(eventBridge: SimEventBridge) {
    this.eventBridge = eventBridge;
  }

  /**
   * Add the statement a Resource describes to its bus's policy.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimCfnEventBusPolicyStatement> {
    const named = simCfnEventBusPolicyStatement(resource, properties);

    return await simCfnEventBridgeResourceCreation(
      eventBusPolicyResourceType,
      resource.logicalId,
      async () => {
        await this.eventBridge.putPermission(
          {
            input: {
              EventBusName: named.busName,
              ...simCfnEventBusPermission(
                properties,
                named.statementId,
                this.eventBridge.findEventBus(named.busName)?.policy.document,
              ),
            },
          },
          options,
        );

        return named;
      },
    );
  }

  /**
   * Take a Resource's statement off its bus, where both are still there.
   */
  async delete(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const { busName, statementId } = simCfnEventBusPolicyStatement(
      resource,
      properties,
    );
    const held = simEventBusPolicyStatements(
      this.eventBridge.findEventBus(busName)?.policy.document,
    );

    if (held.some(({ Sid: sid }) => sid === statementId)) {
      await this.eventBridge.removePermission(
        { input: { EventBusName: busName, StatementId: statementId } },
        options,
      );
    }
  }
}
