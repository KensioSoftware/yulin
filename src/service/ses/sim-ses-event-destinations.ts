import type * as simSesCommands from "./command/sim-ses-command.types.js";
import type { SimSesRequestOptions } from "./command/sim-ses-request-options.js";
import type { SimSesEventFailure } from "./event/sim-ses-event-failures.js";
import { SimSesConfigurationSets } from "./sim-ses-configuration-sets.js";

/**
 * What a configuration set can be given once it exists, which is its event
 * destinations and each group of its options.
 */
export abstract class SimSesEventDestinations extends SimSesConfigurationSets {
  /**
   * The sending events that did not reach their destination, oldest first.
   *
   * SES drops an event it cannot publish and tells nobody. This is the
   * simulator's own accessor, for finding out why a destination got nothing.
   */
  eventDeliveryFailures(): readonly SimSesEventFailure[] {
    return this.commands.eventFailures.all;
  }

  /**
   * Handle a PutConfigurationSetSuppressionOptions Command from the AWS SDK.
   */
  async putConfigurationSetSuppressionOptions(
    command: simSesCommands.SimPutConfigurationSetSuppressionOptionsCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutConfigurationSetOptionsCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.configurationSetOptionCommands.putConfigurationSetSuppressionOptions(
      command,
      options,
    );
  }

  /**
   * Handle a PutConfigurationSetSendingOptions Command from the AWS SDK.
   */
  async putConfigurationSetSendingOptions(
    command: simSesCommands.SimPutConfigurationSetSendingOptionsCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutConfigurationSetOptionsCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.configurationSetOptionCommands.putConfigurationSetSendingOptions(
      command,
      options,
    );
  }

  /**
   * Handle a PutConfigurationSetDeliveryOptions Command from the AWS SDK.
   */
  async putConfigurationSetDeliveryOptions(
    command: simSesCommands.SimPutConfigurationSetDeliveryOptionsCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutConfigurationSetOptionsCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.configurationSetOptionCommands.putConfigurationSetDeliveryOptions(
      command,
      options,
    );
  }

  /**
   * Handle a PutConfigurationSetReputationOptions Command from the AWS SDK.
   */
  async putConfigurationSetReputationOptions(
    command: simSesCommands.SimPutConfigurationSetReputationOptionsCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutConfigurationSetOptionsCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.configurationSetOptionCommands.putConfigurationSetReputationOptions(
      command,
      options,
    );
  }

  /**
   * Handle a CreateConfigurationSetEventDestination Command from the AWS SDK.
   */
  async createConfigurationSetEventDestination(
    command: simSesCommands.SimCreateConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimSesEventDestinationChangeOutput> {
    await this.commands.background.sequence();

    return this.commands.eventDestinationCommands.createConfigurationSetEventDestination(
      command,
      options,
    );
  }

  /**
   * Handle a UpdateConfigurationSetEventDestination Command from the AWS SDK.
   */
  async updateConfigurationSetEventDestination(
    command: simSesCommands.SimUpdateConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimSesEventDestinationChangeOutput> {
    await this.commands.background.sequence();

    return this.commands.eventDestinationCommands.updateConfigurationSetEventDestination(
      command,
      options,
    );
  }

  /**
   * Handle a DeleteConfigurationSetEventDestination Command from the AWS SDK.
   */
  async deleteConfigurationSetEventDestination(
    command: simSesCommands.SimDeleteConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimSesEventDestinationChangeOutput> {
    await this.commands.background.sequence();

    return this.commands.eventDestinationCommands.deleteConfigurationSetEventDestination(
      command,
      options,
    );
  }

  /**
   * Handle a GetConfigurationSetEventDestinations Command from the AWS SDK.
   */
  async getConfigurationSetEventDestinations(
    command: simSesCommands.SimGetConfigurationSetEventDestinationsCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimGetConfigurationSetEventDestinationsCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.eventDestinationCommands.getConfigurationSetEventDestinations(
      command,
      options,
    );
  }
}
