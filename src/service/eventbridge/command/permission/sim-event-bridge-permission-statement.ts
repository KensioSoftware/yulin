import type {
  SimIamPolicyDocumentCondition,
  SimIamPolicyDocumentStatement,
} from "../../../iam/policy/sim-iam-policy.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type {
  SimEventBridgePermissionCondition,
  SimPutPermissionCommandInput,
} from "./permission.command.js";

const everyone = "*";

/**
 * The only action a statement written without a full policy grants.
 */
const permittedAction = "events:PutEvents";

const principalPattern = /^(?:\d{12}|\*)$/u;

const statementIdPattern = /^[\w-]{1,64}$/u;

function refusal(reason: string): SimEventBridgeValidationException {
  return new SimEventBridgeValidationException(`Invalid parameter: ${reason}`);
}

/**
 * Read a statement id, which AWS holds to the same shape wherever it is named.
 */
export function simEventBridgeStatementId(sid: string | undefined): string {
  if (sid === undefined || !statementIdPattern.test(sid)) {
    throw refusal(
      "StatementId is 1 to 64 letters, numbers, hyphens and underscores",
    );
  }

  return sid;
}

/**
 * Read the one condition AWS takes here, which names an organization.
 */
function statementCondition(
  condition: SimEventBridgePermissionCondition | undefined,
): SimIamPolicyDocumentCondition | undefined {
  if (condition === undefined) {
    return undefined;
  }

  const { Type: type, Key: key, Value: value } = condition;

  if (
    type !== "StringEquals" ||
    key !== "aws:PrincipalOrgID" ||
    value === undefined
  ) {
    throw refusal(
      "Condition takes Type StringEquals, Key aws:PrincipalOrgID and the " +
        "organization id as Value. Set any other condition with Policy.",
    );
  }

  return { StringEquals: { "aws:PrincipalOrgID": value } };
}

/**
 * The policy statement a PutPermission without a `Policy` describes.
 *
 * It lets one Account, or everyone, put events on the bus.
 */
export function simEventBridgePermissionStatement(
  input: SimPutPermissionCommandInput,
  busArn: string,
): SimIamPolicyDocumentStatement {
  const { Principal: principal, Action: action } = input;

  if (principal === undefined || !principalPattern.test(principal)) {
    throw refusal("Principal is a 12 digit Account id or *");
  }

  if (action !== permittedAction) {
    throw refusal(`Action is ${permittedAction}`);
  }

  const condition = statementCondition(input.Condition);

  return {
    Sid: simEventBridgeStatementId(input.StatementId),
    Effect: "Allow",
    Principal:
      principal === everyone
        ? everyone
        : { AWS: `arn:aws:iam::${principal}:root` },
    Action: action,
    Resource: busArn,
    ...(condition !== undefined && { Condition: condition }),
  };
}
