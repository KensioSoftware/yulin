import type { BackgroundScheduler } from "../../util/background/background.js";
import type * as simCognitoCommands from "./command/sim-cognito-command.types.js";
import type { SimCognitoCommands } from "./command/sim-cognito-commands.js";
import { SimCognitoFederation } from "./sim-cognito-federation.js";
import type { SimCognitoIdentityProviderRequestOptions } from "./sim-cognito-user-directory.js";

interface SimCognitoResourceServersProperties {
  readonly commands: SimCognitoCommands;
  readonly background: BackgroundScheduler;
}

/**
 * The machine to machine half of simulated Cognito: the resource servers that
 * define custom scopes, and the access token an application gets for itself.
 *
 * The client credentials grant issues the same token at a pool's domain, and
 * `hostedToken` is what answers that.
 */
export abstract class SimCognitoResourceServers extends SimCognitoFederation {
  protected constructor(properties: SimCognitoResourceServersProperties) {
    super(properties);
  }

  /**
   * Handle a CreateResourceServer Command from the SDK.
   */
  async createResourceServer(
    command: simCognitoCommands.SimCreateResourceServerCommand,
    options?: SimCognitoIdentityProviderRequestOptions,
  ): Promise<simCognitoCommands.SimCognitoResourceServerCommandOutput> {
    await this.background.sequence();
    return this.commands.resourceServers.create(command, options);
  }

  /**
   * Handle a DescribeResourceServer Command from the SDK.
   */
  async describeResourceServer(
    command: simCognitoCommands.SimDescribeResourceServerCommand,
    options?: SimCognitoIdentityProviderRequestOptions,
  ): Promise<simCognitoCommands.SimCognitoResourceServerCommandOutput> {
    await this.background.sequence();
    return this.commands.resourceServers.describe(command, options);
  }

  /**
   * Handle an UpdateResourceServer Command from the SDK.
   */
  async updateResourceServer(
    command: simCognitoCommands.SimUpdateResourceServerCommand,
    options?: SimCognitoIdentityProviderRequestOptions,
  ): Promise<simCognitoCommands.SimCognitoResourceServerCommandOutput> {
    await this.background.sequence();
    return this.commands.resourceServers.update(command, options);
  }

  /**
   * Handle a DeleteResourceServer Command from the SDK.
   */
  async deleteResourceServer(
    command: simCognitoCommands.SimDeleteResourceServerCommand,
    options?: SimCognitoIdentityProviderRequestOptions,
  ): Promise<simCognitoCommands.SimDeleteResourceServerCommandOutput> {
    await this.background.sequence();
    return this.commands.resourceServers.delete(command, options);
  }

  /**
   * Handle a ListResourceServers Command from the SDK.
   */
  async listResourceServers(
    command: simCognitoCommands.SimListResourceServersCommand,
    options?: SimCognitoIdentityProviderRequestOptions,
  ): Promise<simCognitoCommands.SimListResourceServersCommandOutput> {
    await this.background.sequence();
    return this.commands.resourceServers.list(command, options);
  }

  /**
   * Handle a GetClientToken Command from the SDK.
   *
   * No caller is read, because real Cognito authorizes this operation with no
   * IAM policy. The app client secret is what it is checked against.
   */
  async getClientToken(
    command: simCognitoCommands.SimGetClientTokenCommand,
  ): Promise<simCognitoCommands.SimGetClientTokenCommandOutput> {
    await this.background.sequence();
    return await this.commands.clientToken.handle(command);
  }
}
