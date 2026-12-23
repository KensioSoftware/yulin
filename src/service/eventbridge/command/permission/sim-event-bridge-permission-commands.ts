import { jsonParse } from "../../../../util/type-guard/json.js";
import type { SimIamPolicyDocument } from "../../../iam/policy/sim-iam-policy.js";
import { SimIamPolicyDocumentValidator } from "../../../iam/validate/sim-iam-policy-document-validator.js";
import {
  SimEventBridgeResourceNotFoundException,
  SimEventBridgeValidationException,
} from "../../error/sim-event-bridge.error.js";
import type { SimEventBridgeBusAccess } from "../bus/sim-event-bridge-bus-access.js";
import type { SimEventBridgeRequestOptions } from "../sim-event-bridge-request-options.js";
import type {
  SimPutPermissionCommand,
  SimPutPermissionCommandOutput,
  SimRemovePermissionCommand,
  SimRemovePermissionCommandOutput,
} from "./permission.command.js";
import { simEventBridgePermissionStatement } from "./sim-event-bridge-permission-statement.js";

const policyValidator: SimIamPolicyDocumentValidator =
  new SimIamPolicyDocumentValidator();

/**
 * Read a whole policy, refusing a document IAM would not take.
 */
function policyDocument(policy: string): SimIamPolicyDocument {
  try {
    policyValidator.validateRequired(policy);

    return jsonParse(policy);
  } catch (error) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Policy Reason: ${String(error)}`,
    );
  }
}

/**
 * The commands that change an event bus's resource policy.
 */
export class SimEventBridgePermissionCommands {
  private readonly access: SimEventBridgeBusAccess;

  constructor(access: SimEventBridgeBusAccess) {
    this.access = access;
  }

  /**
   * Grant on a bus, either with one statement or by replacing its policy.
   */
  putPermission(
    command: SimPutPermissionCommand,
    options?: SimEventBridgeRequestOptions,
  ): SimPutPermissionCommandOutput {
    const { input } = command;
    const bus = this.access.require(
      "events:PutPermission",
      input.EventBusName,
      options,
    );

    if (input.Policy === undefined) {
      bus.policy.put(simEventBridgePermissionStatement(input, bus.arn.value));
    } else {
      bus.policy.replace(policyDocument(input.Policy));
    }

    return { $metadata: {} };
  }

  /**
   * Take one statement, or the whole policy, off a bus.
   */
  removePermission(
    command: SimRemovePermissionCommand,
    options?: SimEventBridgeRequestOptions,
  ): SimRemovePermissionCommandOutput {
    const { EventBusName, RemoveAllPermissions, StatementId } = command.input;
    const bus = this.access.require(
      "events:RemovePermission",
      EventBusName,
      options,
    );

    if (RemoveAllPermissions === true) {
      bus.policy.clear();

      return { $metadata: {} };
    }

    if (StatementId === undefined) {
      throw new SimEventBridgeValidationException(
        "Invalid parameter: StatementId is required unless " +
          "RemoveAllPermissions is true",
      );
    }

    if (!bus.policy.remove(StatementId)) {
      throw new SimEventBridgeResourceNotFoundException(
        `Event bus ${bus.name.value} has no policy statement ${StatementId}.`,
      );
    }

    return { $metadata: {} };
  }
}
