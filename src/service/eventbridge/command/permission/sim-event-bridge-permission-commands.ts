import { simEventBusPolicyStatements } from "../../bus/sim-event-bus-policy.js";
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
import {
  simEventBridgePermissionStatement,
  simEventBridgeStatementId,
} from "./sim-event-bridge-permission-statement.js";
import { simEventBridgePolicyDocument } from "./sim-event-bridge-policy-document.js";

/**
 * One statement of a bus's policy, written out in full.
 */
export interface SimEventBusPolicyStatementInput {
  readonly busName: string;
  readonly statementId: string;
  readonly statement: Readonly<Record<string, unknown>>;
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
      bus.policy.replace(simEventBridgePolicyDocument(input.Policy));
    }

    return { $metadata: {} };
  }

  /**
   * Put one whole statement on a bus, beside the statements it already has.
   *
   * CloudFormation describes a statement this way, and PutPermission only
   * takes one inside a policy replacing the bus's own.
   */
  putStatement(
    { busName, statementId, statement }: SimEventBusPolicyStatementInput,
    options?: SimEventBridgeRequestOptions,
  ): void {
    const bus = this.access.require("events:PutPermission", busName, options);
    const Sid = simEventBridgeStatementId(statementId);
    const document = simEventBridgePolicyDocument(
      JSON.stringify({ Statement: [{ ...statement, Sid }] }),
    );

    for (const read of simEventBusPolicyStatements(document)) {
      bus.policy.put(read);
    }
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

    if (!bus.policy.remove(simEventBridgeStatementId(StatementId))) {
      throw new SimEventBridgeResourceNotFoundException(
        `Event bus ${bus.name.value} has no policy statement ${StatementId}.`,
      );
    }

    return { $metadata: {} };
  }
}
