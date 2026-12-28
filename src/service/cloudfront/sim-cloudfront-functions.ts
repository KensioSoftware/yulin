import type {
  SimCloudFrontFunction,
  SimCloudFrontFunctionName,
} from "./cff/sim-cloudfront-function.js";
import type {
  SimCreateFunctionCommand,
  SimCreateFunctionCommandOutput,
} from "./command/create-function/create-function.command.js";
import type {
  SimDeleteFunctionCommand,
  SimDeleteFunctionCommandOutput,
} from "./command/delete-function/delete-function.command.js";
import type { DeleteFunctionCommandHandlerOptions } from "./command/delete-function/delete-function.handler.js";
import type {
  SimPublishFunctionCommand,
  SimPublishFunctionCommandOutput,
  SimUpdateFunctionCommand,
  SimUpdateFunctionCommandOutput,
} from "./command/function/sim-cf-function-write.types.js";
import type {
  SimDescribeFunctionCommand,
  SimDescribeFunctionCommandOutput,
  SimGetFunctionCommand,
  SimGetFunctionCommandOutput,
  SimListFunctionsCommand,
  SimListFunctionsCommandOutput,
} from "./command/function/sim-cf-function-command.types.js";
import type {
  SimCloudFrontCommands,
  SimCloudFrontRequestOptions,
} from "./sim-cloudfront-commands.js";
import type { SimCloudFrontFunctionMap } from "./command/create-function/create-function.handler.js";
import { SimCloudFrontDistributions } from "./sim-cloudfront-distributions.js";

/**
 * The CloudFront Functions one simulated CloudFront holds, and the commands
 * that work on them. `SimCloudFront` extends this.
 */
export abstract class SimCloudFrontFunctions extends SimCloudFrontDistributions {
  protected readonly cloudFrontFunctions: SimCloudFrontFunctionMap = new Map();

  protected abstract readonly commands: SimCloudFrontCommands;

  /**
   * Handle a Create Function Command from the SDK.
   */
  async createFunction(
    command: SimCreateFunctionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimCreateFunctionCommandOutput> {
    return await this.commands.functions.createFunction(command, options);
  }

  /**
   * Handle a Delete Function Command from the SDK.
   */
  async deleteFunction(
    command: SimDeleteFunctionCommand,
    options?: DeleteFunctionCommandHandlerOptions,
  ): Promise<SimDeleteFunctionCommandOutput> {
    return await this.commands.functions.deleteFunction(command, options);
  }

  /**
   * Handle a List Functions Command from the SDK.
   */
  async listFunctions(
    command: SimListFunctionsCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimListFunctionsCommandOutput> {
    return await this.commands.functions.listFunctions(command, options);
  }

  /**
   * Handle a Describe Function Command from the SDK.
   */
  async describeFunction(
    command: SimDescribeFunctionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimDescribeFunctionCommandOutput> {
    return await this.commands.functions.describeFunction(command, options);
  }

  /**
   * Handle a Get Function Command from the SDK.
   */
  async getFunction(
    command: SimGetFunctionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimGetFunctionCommandOutput> {
    return await this.commands.functions.getFunction(command, options);
  }

  /**
   * Handle an Update Function Command from the SDK.
   */
  async updateFunction(
    command: SimUpdateFunctionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimUpdateFunctionCommandOutput> {
    return await this.commands.functions.updateFunction(command, options);
  }

  /**
   * Handle a Publish Function Command from the SDK.
   */
  async publishFunction(
    command: SimPublishFunctionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimPublishFunctionCommandOutput> {
    return await this.commands.functions.publishFunction(command, options);
  }

  /**
   * Get a sim CloudFront Function by name.
   */
  getCloudFrontFunctionByName(
    cloudFrontFunctionName: SimCloudFrontFunctionName | string,
  ): SimCloudFrontFunction | undefined {
    return this.cloudFrontFunctions.get(
      cloudFrontFunctionName as SimCloudFrontFunctionName,
    );
  }
}
