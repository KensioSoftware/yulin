import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimIamPolicyDocument } from "../../../iam/policy/sim-iam-policy.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import { SimEventBusName } from "../../bus/sim-event-bus-name.js";
import { simEventBusPolicyStatements } from "../../bus/sim-event-bus-policy.js";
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
 * What PutPermission is asked for.
 *
 * A `Statement` joins the statements the bus already has, since PutPermission
 * takes a whole policy. The older `Action`, `Principal` and `Condition` are
 * the arguments PutPermission takes for one statement.
 */
export function simCfnEventBusPermission(
  properties: SimCfnTemplateValueRecord,
  statementId: string,
  held: SimIamPolicyDocument | undefined,
): Record<string, unknown> {
  const {
    Statement: statement,
    Action: action,
    Principal: principal,
    Condition: condition,
  } = properties;

  if (!isRecord(statement)) {
    return {
      StatementId: statementId,
      Action: action,
      Principal: principal,
      Condition: condition,
    };
  }

  const others = simEventBusPolicyStatements(held).filter(
    ({ Sid: sid }) => sid !== statementId,
  );

  return {
    Policy: JSON.stringify({
      Version: "2012-10-17",
      ...held,
      Statement: [...others, { ...statement, Sid: statementId }],
    }),
  };
}
