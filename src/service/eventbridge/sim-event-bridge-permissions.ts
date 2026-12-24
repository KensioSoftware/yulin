import type * as simEventBridgeCommands from "./command/sim-event-bridge-command.types.js";
import type { SimEventBusPolicyStatementInput } from "./command/permission/sim-event-bridge-permission-commands.js";
import type { SimEventBridgeRequestOptions } from "./command/sim-event-bridge-request-options.js";
import type { SimEventBridgeInboundEvents } from "./routing/sim-event-bridge-inbound-events.js";
import { SimEventBridgeTagging } from "./sim-event-bridge-tagging.js";

/**
 * Who may put events on this scope's buses, and how another scope's events
 * arrive.
 */
export abstract class SimEventBridgePermissions extends SimEventBridgeTagging {
  /**
   * The way onto this scope's buses for another scope of the simulation.
   *
   * A test sends an event to another Account with PutEvents and the bus ARN.
   */
  get inboundEvents(): SimEventBridgeInboundEvents {
    return this.commands.inboundEvents;
  }

  /**
   * Handle a PutPermission Command from the SDK.
   */
  async putPermission(
    command: simEventBridgeCommands.SimPutPermissionCommand,
    options?: SimEventBridgeRequestOptions,
  ): Promise<simEventBridgeCommands.SimPutPermissionCommandOutput> {
    await this.background.sequence();
    return this.commands.permissions.putPermission(command, options);
  }

  /**
   * Put one whole statement on a bus's policy, for CloudFormation.
   *
   * The statement joins whatever the policy holds when it is written.
   */
  async putPolicyStatement(
    input: SimEventBusPolicyStatementInput,
    options?: SimEventBridgeRequestOptions,
  ): Promise<void> {
    await this.background.sequence();
    this.commands.permissions.putStatement(input, options);
  }

  /**
   * Handle a RemovePermission Command from the SDK.
   */
  async removePermission(
    command: simEventBridgeCommands.SimRemovePermissionCommand,
    options?: SimEventBridgeRequestOptions,
  ): Promise<simEventBridgeCommands.SimRemovePermissionCommandOutput> {
    await this.background.sequence();
    return this.commands.permissions.removePermission(command, options);
  }
}
