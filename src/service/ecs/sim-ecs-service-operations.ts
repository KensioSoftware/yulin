import type * as simEcsCommands from "./command/sim-ecs-command.types.js";
import type { SimEcsRequestOptions } from "./command/sim-ecs-request-options.js";
import type { SimEcsCommands } from "./sim-ecs-commands.js";

/**
 * The simulated ECS operations on services and on tags.
 *
 * Clusters, task definitions and tasks are on SimEcs.
 */
export abstract class SimEcsServiceOperations {
  protected abstract readonly commands: SimEcsCommands;

  /**
   * Handle a CreateService Command from the SDK.
   */
  async createService(
    command: simEcsCommands.SimCreateServiceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimCreateServiceCommandOutput> {
    return await this.commands.createService.handle(command, options);
  }

  /**
   * Handle an UpdateService Command from the SDK.
   */
  async updateService(
    command: simEcsCommands.SimUpdateServiceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimUpdateServiceCommandOutput> {
    return await this.commands.updateService.handle(command, options);
  }

  /**
   * Handle a DescribeServices Command from the SDK.
   */
  async describeServices(
    command: simEcsCommands.SimDescribeServicesCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimDescribeServicesCommandOutput> {
    return await this.commands.describeServices.handle(command, options);
  }

  /**
   * Handle a DeleteService Command from the SDK.
   */
  async deleteService(
    command: simEcsCommands.SimDeleteServiceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimDeleteServiceCommandOutput> {
    return await this.commands.deleteService.handle(command, options);
  }

  /**
   * Handle a ListServices Command from the SDK.
   */
  async listServices(
    command: simEcsCommands.SimListServicesCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimListServicesCommandOutput> {
    return await this.commands.listServices.handle(command, options);
  }

  /**
   * Handle a TagResource Command from the SDK.
   */
  async tagResource(
    command: simEcsCommands.SimTagResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimTagResourceCommandOutput> {
    return await this.commands.tagResource.handle(command, options);
  }

  /**
   * Handle an UntagResource Command from the SDK.
   */
  async untagResource(
    command: simEcsCommands.SimUntagResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimUntagResourceCommandOutput> {
    return await this.commands.untagResource.handle(command, options);
  }

  /**
   * Handle a ListTagsForResource Command from the SDK.
   */
  async listTagsForResource(
    command: simEcsCommands.SimListTagsForResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<simEcsCommands.SimListTagsForResourceCommandOutput> {
    return await this.commands.listTagsForResource.handle(command, options);
  }
}
