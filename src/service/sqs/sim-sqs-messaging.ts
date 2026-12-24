import type { SimSqsChangeMessageVisibility } from "./command/message/sim-sqs-change-message-visibility.js";
import type { SimSqsDeleteMessageCommands } from "./command/message/sim-sqs-delete-message-commands.js";
import type { SimSqsReceiveMessage } from "./command/message/sim-sqs-receive-message.js";
import type { SimSqsSendMessageCommands } from "./command/message/sim-sqs-send-message-commands.js";
import type * as simSqsCommands from "./command/sim-sqs-command.types.js";
import type { SimSqsRequestOptions } from "./command/sim-sqs-request-options.js";
import { SimSqsAdministration } from "./sim-sqs-administration.js";

/**
 * The commands that send, receive and delete messages.
 *
 * `SimSqs` extends this, as it does `SimSqsTagging`, to keep the facade to a
 * readable size.
 */
export abstract class SimSqsMessaging extends SimSqsAdministration {
  protected abstract readonly sendCommands: SimSqsSendMessageCommands;
  protected abstract readonly receiveCommand: SimSqsReceiveMessage;
  protected abstract readonly deletionCommands: SimSqsDeleteMessageCommands;
  protected abstract readonly visibilityCommand: SimSqsChangeMessageVisibility;

  /**
   * Handle a SendMessage Command from the SDK.
   */
  async sendMessage(
    command: simSqsCommands.SimSendMessageCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimSendMessageCommandOutput> {
    await this.background.sequence();
    return this.sendCommands.send(command, options);
  }

  /**
   * Handle a SendMessageBatch Command from the SDK.
   */
  async sendMessageBatch(
    command: simSqsCommands.SimSendMessageBatchCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimSendMessageBatchCommandOutput> {
    await this.background.sequence();
    return this.sendCommands.sendBatch(command, options);
  }

  /**
   * Handle a ReceiveMessage Command from the SDK.
   */
  async receiveMessage(
    command: simSqsCommands.SimReceiveMessageCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimReceiveMessageCommandOutput> {
    await this.background.sequence();
    return this.receiveCommand.handle(command, options);
  }

  /**
   * Handle a DeleteMessage Command from the SDK.
   */
  async deleteMessage(
    command: simSqsCommands.SimDeleteMessageCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimDeleteMessageCommandOutput> {
    await this.background.sequence();
    return this.deletionCommands.deleteMessage(command, options);
  }

  /**
   * Handle a DeleteMessageBatch Command from the SDK.
   */
  async deleteMessageBatch(
    command: simSqsCommands.SimDeleteMessageBatchCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimDeleteMessageBatchCommandOutput> {
    await this.background.sequence();
    return this.deletionCommands.deleteMessageBatch(command, options);
  }

  /**
   * Handle a ChangeMessageVisibility Command from the SDK.
   */
  async changeMessageVisibility(
    command: simSqsCommands.SimChangeMessageVisibilityCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimChangeMessageVisibilityCommandOutput> {
    await this.background.sequence();
    return this.visibilityCommand.handle(command, options);
  }

  /**
   * Handle a ChangeMessageVisibilityBatch Command from the SDK.
   */
  async changeMessageVisibilityBatch(
    command: simSqsCommands.SimChangeMessageVisibilityBatchCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimChangeMessageVisibilityBatchCommandOutput> {
    await this.background.sequence();
    return this.visibilityCommand.handleBatch(command, options);
  }
}
