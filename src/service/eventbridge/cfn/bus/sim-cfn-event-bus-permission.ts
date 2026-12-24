import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import { SimEventBusName } from "../../bus/sim-event-bus-name.js";
import type { SimEventBridge } from "../../sim-event-bridge.js";
import { simCfnEventBridgeResourceError } from "../sim-cfn-event-bridge-resource-error.js";
import { eventBusPolicyResourceType } from "../sim-cfn-event-bridge-resource-types.js";

/**
 * Which statement of which bus an AWS::Events::EventBusPolicy describes.
 */
export interface SimCfnEventBusPolicyStatement {
  readonly busName: string;
  readonly statementId: string;
}

/**
 * Read which statement a Resource describes, and on which bus.
 */
export function simCfnEventBusPolicyStatement(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): SimCfnEventBusPolicyStatement {
  const {
    StatementId: statementId,
    EventBusName: busName = SimEventBusName.default().value,
  } = properties;

  if (typeof statementId !== "string" || typeof busName !== "string") {
    throw simCfnEventBridgeResourceError(
      eventBusPolicyResourceType,
      resource.logicalId,
      "StatementId is required, and it and EventBusName are strings",
    );
  }

  return { busName, statementId };
}

/**
 * Put the statement a Resource describes on its bus.
 *
 * A `Statement` is a whole policy statement. The older `Action`, `Principal`
 * and `Condition` are the arguments PutPermission takes for one.
 */
export async function putSimCfnEventBusPermission(
  eventBridge: SimEventBridge,
  properties: SimCfnTemplateValueRecord,
  named: SimCfnEventBusPolicyStatement,
  options: SimCfnResourceCallerOptions | undefined,
): Promise<void> {
  const { Statement: statement, Action, Principal, Condition } = properties;

  if (isRecord(statement)) {
    await eventBridge.putPolicyStatement({ ...named, statement }, options);

    return;
  }

  const input: Record<string, unknown> = {
    EventBusName: named.busName,
    StatementId: named.statementId,
    Action,
    Principal,
    Condition,
  };

  await eventBridge.putPermission({ input }, options);
}
