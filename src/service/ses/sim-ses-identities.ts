import type * as simSesCommands from "./command/sim-ses-command.types.js";
import type { SimSesRequestOptions } from "./command/sim-ses-request-options.js";
import type { SimSesIdentity } from "./identity/sim-ses-identity.js";
import { SimSesEventDestinations } from "./sim-ses-event-destinations.js";

/**
 * The identity half of simulated SES, which decides who an account can send as
 * and how.
 */
export abstract class SimSesIdentities extends SimSesEventDestinations {
  /**
   * Find an identity by the address or domain it names.
   *
   * The simulator's own accessor, for tests inspecting identity state without
   * going through a Command and its authorization.
   */
  findIdentity(emailIdentity: string): SimSesIdentity | undefined {
    return this.commands.identities.find(emailIdentity);
  }

  /**
   * Every identity in this scope, in the order they were created.
   */
  allIdentities(): readonly SimSesIdentity[] {
    return this.commands.identities.all;
  }

  /**
   * Treat an identity as having completed verification, creating it if it is
   * not there.
   *
   * This is a deliberate divergence from AWS, and the only way an identity
   * becomes verified here. Real SES verifies an address by emailing it a link
   * and a domain by looking for DNS records, neither of which can happen
   * inside a test process, so the act of proving ownership is the simulator's
   * to perform rather than an API operation to call.
   *
   * Creating a missing identity is the convenience part: verifying is what a
   * test setting up a mailbox actually means, and making it say so in two
   * calls buys nothing.
   */
  verifyIdentity(emailIdentity: string): SimSesIdentity {
    const identity =
      this.commands.identities.find(emailIdentity) ??
      this.commands.identities.create(
        emailIdentity,
        this.commands.background.now(),
      );

    identity.verify();

    return identity;
  }

  /**
   * Handle a CreateEmailIdentity Command from the SDK.
   */
  async createEmailIdentity(
    command: simSesCommands.SimCreateEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimCreateEmailIdentityCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.identityCommands.createEmailIdentity(command, options);
  }

  /**
   * Handle a GetEmailIdentity Command from the SDK.
   */
  async getEmailIdentity(
    command: simSesCommands.SimGetEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimGetEmailIdentityCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.identityCommands.getEmailIdentity(command, options);
  }

  /**
   * Handle a ListEmailIdentities Command from the SDK.
   */
  async listEmailIdentities(
    command: simSesCommands.SimListEmailIdentitiesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimListEmailIdentitiesCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.identityCommands.listEmailIdentities(command, options);
  }

  /**
   * Handle a DeleteEmailIdentity Command from the SDK.
   */
  async deleteEmailIdentity(
    command: simSesCommands.SimDeleteEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimDeleteEmailIdentityCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.identityCommands.deleteEmailIdentity(command, options);
  }

  /**
   * Handle a PutEmailIdentityDkimAttributes Command from the AWS SDK.
   */
  async putEmailIdentityDkimAttributes(
    command: simSesCommands.SimPutEmailIdentityDkimAttributesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutEmailIdentityAttributesCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.identityAttributeCommands.putEmailIdentityDkimAttributes(
      command,
      options,
    );
  }

  /**
   * Handle a PutEmailIdentityDkimSigningAttributes Command from the AWS SDK.
   */
  async putEmailIdentityDkimSigningAttributes(
    command: simSesCommands.SimPutEmailIdentityDkimSigningAttributesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutEmailIdentityDkimSigningAttributesCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.identityAttributeCommands.putEmailIdentityDkimSigningAttributes(
      command,
      options,
    );
  }

  /**
   * Handle a PutEmailIdentityMailFromAttributes Command from the AWS SDK.
   */
  async putEmailIdentityMailFromAttributes(
    command: simSesCommands.SimPutEmailIdentityMailFromAttributesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutEmailIdentityAttributesCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.identityAttributeCommands.putEmailIdentityMailFromAttributes(
      command,
      options,
    );
  }

  /**
   * Handle a PutEmailIdentityFeedbackAttributes Command from the AWS SDK.
   */
  async putEmailIdentityFeedbackAttributes(
    command: simSesCommands.SimPutEmailIdentityFeedbackAttributesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutEmailIdentityAttributesCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.identityAttributeCommands.putEmailIdentityFeedbackAttributes(
      command,
      options,
    );
  }

  /**
   * Handle a PutEmailIdentityConfigurationSetAttributes Command from the AWS SDK.
   */
  async putEmailIdentityConfigurationSetAttributes(
    command: simSesCommands.SimPutEmailIdentityConfigurationSetAttributesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimPutEmailIdentityAttributesCommandOutput> {
    await this.commands.background.sequence();

    return this.commands.identityAttributeCommands.putEmailIdentityConfigurationSetAttributes(
      command,
      options,
    );
  }
}
