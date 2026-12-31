import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type { SimAwsCaller } from "../aws/caller/sim-aws-caller.js";
import type * as simSsmCommands from "./command/sim-ssm-command.types.js";
import { SimSsmCfnResourceFactory } from "./cfn/sim-cfn-ssm-resource-factory.js";
import { SimCfnSsmDynamicReferenceResolver } from "./cfn/dynamic/sim-cfn-ssm-dynamic-reference-resolver.js";
import { SimCfnSsmSecureDynamicReferenceResolver } from "./cfn/dynamic/sim-cfn-ssm-secure-dynamic-reference-resolver.js";
import { SimCfnSsmParameterValueReader } from "./cfn/parameter/sim-cfn-ssm-parameter-value-reader.js";
import type { SimSsmParameter } from "./parameter/sim-ssm-parameter.js";
import { SimSsmCommands, type SimSsmProperties } from "./sim-ssm-commands.js";
import { SimSsmSdkCommandRouter } from "./sdk/sim-ssm-sdk-command-router.js";

export interface SimSsmRequestOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * Simulated SSM Parameter Store. Handles SDK commands. Emulates AWS behaviour
 * and state.
 *
 * Parameters are scoped to an account and region, as they are on real AWS: a
 * parameter name is unique within one of those scopes and its ARN names the
 * region.
 *
 * Only Parameter Store is simulated. Nothing else in Systems Manager is.
 */
export class SimSsm {
  private readonly commands: SimSsmCommands;
  private readonly background: BackgroundScheduler;
  private readonly sdkRouter = new SimSsmSdkCommandRouter(this);
  private readonly cfnFactory = new SimSsmCfnResourceFactory({ ssm: this });

  constructor(properties: SimSsmProperties = {}) {
    this.background = properties.background ?? new BackgroundTasks();
    this.commands = new SimSsmCommands({
      ...properties,
      background: this.background,
    });
  }

  /**
   * Find a parameter by name, with or without its leading slash.
   *
   * This is the simulator's own accessor, for tests seeding or inspecting
   * parameter state without going through a Command and its authorization.
   */
  findParameter(name: string): SimSsmParameter | undefined {
    return this.commands.parameters.find(name);
  }

  /**
   * Handle a PutParameter Command from the SDK.
   */
  async putParameter(
    command: simSsmCommands.SimPutParameterCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimPutParameterCommandOutput> {
    await this.background.sequence();
    return await this.commands.put.handle(command, options);
  }

  /**
   * Handle a GetParameter Command from the SDK.
   */
  async getParameter(
    command: simSsmCommands.SimGetParameterCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimGetParameterCommandOutput> {
    await this.background.sequence();
    return await this.commands.read.get(command, options);
  }

  /**
   * Handle a GetParameters Command from the SDK.
   */
  async getParameters(
    command: simSsmCommands.SimGetParametersCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimGetParametersCommandOutput> {
    await this.background.sequence();
    return await this.commands.read.getMany(command, options);
  }

  /**
   * Handle a GetParametersByPath Command from the SDK.
   */
  async getParametersByPath(
    command: simSsmCommands.SimGetParametersByPathCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimGetParametersByPathCommandOutput> {
    await this.background.sequence();
    return await this.commands.path.handle(command, options);
  }

  /**
   * Handle a GetParameterHistory Command from the SDK.
   */
  async getParameterHistory(
    command: simSsmCommands.SimGetParameterHistoryCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimGetParameterHistoryCommandOutput> {
    await this.background.sequence();
    return await this.commands.history.handle(command, options);
  }

  /**
   * Handle a LabelParameterVersion Command from the SDK.
   */
  async labelParameterVersion(
    command: simSsmCommands.SimLabelParameterVersionCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimLabelParameterVersionCommandOutput> {
    await this.background.sequence();
    return this.commands.labels.label(command, options);
  }

  /**
   * Handle an UnlabelParameterVersion Command from the SDK.
   */
  async unlabelParameterVersion(
    command: simSsmCommands.SimUnlabelParameterVersionCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimUnlabelParameterVersionCommandOutput> {
    await this.background.sequence();
    return this.commands.labels.unlabel(command, options);
  }

  /**
   * Handle a DeleteParameter Command from the SDK.
   */
  async deleteParameter(
    command: simSsmCommands.SimDeleteParameterCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimDeleteParameterCommandOutput> {
    await this.background.sequence();
    return this.commands.deletion.delete(command, options);
  }

  /**
   * Handle a DeleteParameters Command from the SDK.
   */
  async deleteParameters(
    command: simSsmCommands.SimDeleteParametersCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimDeleteParametersCommandOutput> {
    await this.background.sequence();
    return this.commands.deletion.deleteMany(command, options);
  }

  /**
   * Handle a DescribeParameters Command from the SDK.
   */
  async describeParameters(
    command: simSsmCommands.SimDescribeParametersCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimDescribeParametersCommandOutput> {
    await this.background.sequence();
    return this.commands.describe.handle(command, options);
  }

  /**
   * Handle an AddTagsToResource Command from the SDK.
   */
  async addTagsToResource(
    command: simSsmCommands.SimAddTagsToResourceCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimAddTagsToResourceCommandOutput> {
    await this.background.sequence();
    return this.commands.tags.add(command, options);
  }

  /**
   * Handle a RemoveTagsFromResource Command from the SDK.
   */
  async removeTagsFromResource(
    command: simSsmCommands.SimRemoveTagsFromResourceCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimRemoveTagsFromResourceCommandOutput> {
    await this.background.sequence();
    return this.commands.tags.remove(command, options);
  }

  /**
   * Handle a ListTagsForResource Command from the SDK.
   */
  async listTagsForResource(
    command: simSsmCommands.SimSsmListTagsForResourceCommand,
    options?: SimSsmRequestOptions,
  ): Promise<simSsmCommands.SimSsmListTagsForResourceCommandOutput> {
    await this.background.sequence();
    return this.commands.tags.list(command, options);
  }

  /**
   * Get the CloudFormation Resource factory for AWS::SSM::* Resources.
   */
  cfnResourceFactory(): SimSsmCfnResourceFactory {
    return this.cfnFactory;
  }

  /**
   * Get the resolver for `{{resolve:ssm:...}}` dynamic references.
   *
   * The caller is the principal the deployment holding the reference runs as,
   * which the parameter is read as. Left out where the deployment named none,
   * leaving the read as the Account root.
   */
  cfnDynamicReferenceResolver(
    caller?: SimAwsCaller,
  ): SimCfnSsmDynamicReferenceResolver {
    return new SimCfnSsmDynamicReferenceResolver({ ssm: this, caller });
  }

  /**
   * Get the resolver for `{{resolve:ssm-secure:...}}` dynamic references.
   *
   * The caller is the principal the deployment holding the reference runs as,
   * which the parameter is read as. Left out where the deployment named none,
   * leaving the read as the Account root.
   */
  cfnSecureDynamicReferenceResolver(
    caller?: SimAwsCaller,
  ): SimCfnSsmSecureDynamicReferenceResolver {
    return new SimCfnSsmSecureDynamicReferenceResolver({ ssm: this, caller });
  }

  /**
   * Get the reader for `AWS::SSM::Parameter::Value<...>` template Parameters.
   */
  cfnParameterValueReader(): SimCfnSsmParameterValueReader {
    return new SimCfnSsmParameterValueReader({ ssm: this });
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.sdkRouter;
  }
}
