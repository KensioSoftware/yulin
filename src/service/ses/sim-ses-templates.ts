import type * as simSesCommands from "./command/sim-ses-command.types.js";
import type { SimSesRequestOptions } from "./command/sim-ses-request-options.js";
import type { SimSesRenderingFailure } from "./email/sim-ses-rendering-failures.js";
import type { SimSesCommands } from "./sim-ses-commands.js";
import type { SimSesTemplate } from "./template/sim-ses-template.js";

interface SimSesTemplatesProperties {
  readonly commands: SimSesCommands;
}

/**
 * The email template half of simulated SES.
 *
 * `SimSesV2` reaches it by extending this, the way it reaches the suppression
 * list and the configuration sets.
 */
export abstract class SimSesTemplates {
  protected readonly commands: SimSesCommands;

  protected constructor(properties: SimSesTemplatesProperties) {
    this.commands = properties.commands;
  }

  /**
   * Every message this scope accepted and could not render, oldest first.
   *
   * SES answers a send before it renders the template, so the caller sees a
   * message id either way. None of these is in `sentEmails`.
   */
  renderingFailures(): readonly SimSesRenderingFailure[] {
    return this.commands.renderingFailures.all;
  }

  /**
   * Find a template by name.
   *
   * The simulator's own accessor, for tests seeding or inspecting template
   * state without going through a Command and its authorization.
   */
  findTemplate(templateName: string): SimSesTemplate | undefined {
    return this.commands.templates.find(templateName);
  }

  /**
   * Every template in this scope, in the order they were created.
   */
  allTemplates(): readonly SimSesTemplate[] {
    return this.commands.templates.all;
  }

  /**
   * Handle a CreateEmailTemplate Command from the SDK.
   */
  async createEmailTemplate(
    command: simSesCommands.SimCreateEmailTemplateCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimCreateEmailTemplateCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.templateCommands.createEmailTemplate(command, options);
  }

  /**
   * Handle a GetEmailTemplate Command from the SDK.
   */
  async getEmailTemplate(
    command: simSesCommands.SimGetEmailTemplateCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimGetEmailTemplateCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.templateCommands.getEmailTemplate(command, options);
  }

  /**
   * Handle an UpdateEmailTemplate Command from the SDK.
   */
  async updateEmailTemplate(
    command: simSesCommands.SimUpdateEmailTemplateCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimUpdateEmailTemplateCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.templateCommands.updateEmailTemplate(command, options);
  }

  /**
   * Handle a ListEmailTemplates Command from the SDK.
   */
  async listEmailTemplates(
    command: simSesCommands.SimListEmailTemplatesCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimListEmailTemplatesCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.templateCommands.listEmailTemplates(command, options);
  }

  /**
   * Handle a DeleteEmailTemplate Command from the SDK.
   */
  async deleteEmailTemplate(
    command: simSesCommands.SimDeleteEmailTemplateCommand,
    options?: SimSesRequestOptions,
  ): Promise<simSesCommands.SimDeleteEmailTemplateCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.templateCommands.deleteEmailTemplate(command, options);
  }
}
