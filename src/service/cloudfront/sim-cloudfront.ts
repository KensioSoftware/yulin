import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimArn } from "../aws/arn.js";
import type { SimCfnServiceResourceFactory } from "../cloudformation/resource/factory/sim-cfn-resource-factory.type.js";
import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type { SimCloudFrontFunction } from "./cff/sim-cloudfront-function.js";
import type { SimCfnCfAuthorizer } from "./cfn/sim-cfn-cf-authorizer.js";
import { SimCloudFrontCloudFormationResourceFactory } from "./cfn/sim-cfn-cloudfront-resource-factory.js";
import type {
  SimCreateDistributionCommand,
  SimCreateDistributionCommandOutput,
} from "./command/create-distribution/create-distribution.command.js";
import type {
  SimDeleteDistributionCommand,
  SimDeleteDistributionCommandOutput,
} from "./command/delete-distribution/delete-distribution.command.js";
import type {
  SimGetDistributionConfigCommand,
  SimGetDistributionConfigCommandOutput,
  SimListDistributionsCommand,
  SimListDistributionsCommandOutput,
} from "./command/distribution/sim-cf-distribution-read.types.js";
import type {
  SimGetDistributionCommand,
  SimGetDistributionCommandOutput,
} from "./command/get-distribution/get-distribution.command.js";
import type {
  SimCreateInvalidationCommand,
  SimCreateInvalidationCommandOutput,
  SimGetInvalidationCommand,
  SimGetInvalidationCommandOutput,
  SimListInvalidationsCommand,
  SimListInvalidationsCommandOutput,
} from "./command/invalidation/sim-cf-invalidation-command.types.js";
import type {
  SimUpdateDistributionCommand,
  SimUpdateDistributionCommandOutput,
} from "./command/update-distribution/update-distribution.command.js";
import { SimCloudFrontFunctions } from "./sim-cloudfront-functions.js";
import type { SimCfKeyValueStoreCommands } from "./key-value-store/sim-cf-key-value-store-commands.js";
import type { SimCloudFrontKeyValueStoreApi } from "./sim-cloudfront-key-value-store.js";
import { simCffNameInArn } from "./cff/sim-cff-arn.js";
import { SimCloudFrontSdkCommandRouter } from "./sdk/sim-cloudfront-sdk-command-router.js";
import {
  SimCloudFrontCommands,
  type SimCloudFrontProperties,
  type SimCloudFrontRequestOptions,
} from "./sim-cloudfront-commands.js";

export type {
  SimCloudFrontProperties,
  SimCloudFrontRequestOptions,
} from "./sim-cloudfront-commands.js";

/**
 * Simulated CloudFront. Handles SDK commands. Emulates AWS behaviour and state.
 */
export class SimCloudFront extends SimCloudFrontFunctions {
  protected readonly commands: SimCloudFrontCommands;

  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly cfnFactory = new SimCloudFrontCloudFormationResourceFactory(
    this,
  );
  private readonly sdkRouter = new SimCloudFrontSdkCommandRouter(this);

  constructor(properties: SimCloudFrontProperties = {}) {
    super(properties.cloudFrontRegistry);
    this.accountRegionScope =
      properties.accountRegionScope ?? simAwsAccountRegionScopeFactory.make();
    this.commands = new SimCloudFrontCommands({
      ...properties,
      cloudFrontRegistry: this.cloudFrontRegistry,
      accountId: this.accountRegionScope.accountId,
      distributions: this.distributions,
      cloudFrontFunctions: this.cloudFrontFunctions,
      originAccessControls: this.originAccessControls,
      responseHeadersPolicies: this.responseHeadersPolicies,
      cachePolicies: this.cachePolicies,
      originRequestPolicies: this.originRequestPolicies,
    });
  }

  /**
   * The key value store commands, and the stores they work on.
   */
  keyValueStores(): SimCfKeyValueStoreCommands {
    return this.commands.keyValueStores;
  }

  /**
   * The key value store data API over this sim CloudFront's stores.
   *
   * This is what the separate `@aws-sdk/client-cloudfront-keyvaluestore`
   * client talks to, reached from SimAws as `cloudFrontKeyValueStore()`.
   */
  keyValueStoreApi(): SimCloudFrontKeyValueStoreApi {
    return this.commands.keyValueStoreApi;
  }

  /**
   * Handle a Create Distribution Command from the SDK.
   */
  async createDistribution(
    command: SimCreateDistributionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimCreateDistributionCommandOutput> {
    return await this.commands.createDistribution(command, options);
  }

  /**
   * Handle a Get Distribution Command from the SDK.
   */
  async getDistribution(
    command: SimGetDistributionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimGetDistributionCommandOutput> {
    return await this.commands.getDistribution(command, options);
  }

  /**
   * Handle an Update Distribution Command from the SDK.
   */
  async updateDistribution(
    command: SimUpdateDistributionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimUpdateDistributionCommandOutput> {
    return await this.commands.updateDistribution(command, options);
  }

  /**
   * Handle a Delete Distribution Command from the SDK.
   */
  async deleteDistribution(
    command: SimDeleteDistributionCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimDeleteDistributionCommandOutput> {
    return await this.commands.deleteDistribution(command, options);
  }

  /**
   * Handle a Create Invalidation Command from the SDK.
   */
  async createInvalidation(
    command: SimCreateInvalidationCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimCreateInvalidationCommandOutput> {
    return await this.commands.invalidations.createInvalidation(
      command,
      options,
    );
  }

  /**
   * Handle a Get Invalidation Command from the SDK.
   */
  async getInvalidation(
    command: SimGetInvalidationCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimGetInvalidationCommandOutput> {
    return await this.commands.invalidations.getInvalidation(command, options);
  }

  /**
   * Handle a List Invalidations Command from the SDK.
   */
  async listInvalidations(
    command: SimListInvalidationsCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimListInvalidationsCommandOutput> {
    return await this.commands.invalidations.listInvalidations(
      command,
      options,
    );
  }

  /**
   * Handle a Get Distribution Config Command from the SDK.
   */
  async getDistributionConfig(
    command: SimGetDistributionConfigCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimGetDistributionConfigCommandOutput> {
    return await this.commands.distributionReads.getDistributionConfig(
      command,
      options,
    );
  }

  /**
   * Handle a List Distributions Command from the SDK.
   */
  async listDistributions(
    command: SimListDistributionsCommand,
    options?: SimCloudFrontRequestOptions,
  ): Promise<SimListDistributionsCommandOutput> {
    return await this.commands.distributionReads.listDistributions(
      command,
      options,
    );
  }

  /**
   * Get a sim CloudFront Function by ARN.
   */
  getCloudFrontFunctionByArn(
    cloudFrontFunctionArn: SimArn,
  ): SimCloudFrontFunction | undefined {
    const name = simCffNameInArn(
      cloudFrontFunctionArn,
      this.accountRegionScope.accountId,
    );

    return name === undefined ? undefined : this.cloudFrontFunctions.get(name);
  }

  /**
   * How the CloudFormation Resource factory authorizes a deployment's caller
   * for the Resources it creates without a command of their own.
   */
  cfnAuthorizer(): SimCfnCfAuthorizer {
    return this.commands.cfnAuthorizer;
  }

  /**
   * Get this service's CloudFormation Resource factory.
   */
  cfnResourceFactory(): SimCfnServiceResourceFactory {
    return this.cfnFactory;
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.sdkRouter;
  }
}
