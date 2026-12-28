import type { CommandHandler } from "../../../../command/command-handler.js";
import type {
  SimCreateFunctionCommand,
  SimCreateFunctionCommandOutput,
} from "./create-function.command.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import {
  SimCloudFrontFunction,
  type SimCloudFrontFunctionName,
} from "../../cff/sim-cloudfront-function.js";
import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../../../util/background/background.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import {
  SimIamAllowAllAuth,
  type SimIamInterServiceAuthZ,
} from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { CreateFunctionAuthorizer } from "./create-function-authorizer.js";
import { SimCloudFrontFunctionAlreadyExists } from "../../error/sim-cf-write-refusal.error.js";
import { simCfFunctionSummary } from "../function/sim-cf-function-summary.js";
import { simCfFunctionVersion } from "../function/sim-cf-function-version.js";
import { SimCloudFrontKeyValueStoreRegistry } from "../../key-value-store/sim-cf-key-value-store-registry.js";

export type SimCloudFrontFunctionMap = Map<
  SimCloudFrontFunctionName,
  SimCloudFrontFunction
>;

interface CreateFunctionCommandHandlerProperties {
  accountId: SimAwsAccountId;
  cloudFrontFunctions?: SimCloudFrontFunctionMap;
  iam?: SimIamInterServiceAuthZ;
  background?: BackgroundScheduler;
  keyValueStores?: SimCloudFrontKeyValueStoreRegistry;
}

interface CreateFunctionCommandHandlerOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * Simulated CloudFront CreateFunctionCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/CreateFunctionCommand/
 */
export class CreateFunctionCommandHandler implements CommandHandler<
  SimCreateFunctionCommand,
  SimCreateFunctionCommandOutput
> {
  private readonly accountId: SimAwsAccountId;
  private readonly cloudFrontFunctions: SimCloudFrontFunctionMap;
  private readonly authorizer: CreateFunctionAuthorizer;
  private readonly background: BackgroundScheduler;
  private readonly keyValueStores: SimCloudFrontKeyValueStoreRegistry;

  constructor(properties: CreateFunctionCommandHandlerProperties) {
    const {
      accountId,
      cloudFrontFunctions = new Map() as SimCloudFrontFunctionMap,
      iam = new SimIamAllowAllAuth(),
      background = new BackgroundTasks(),
      keyValueStores = new SimCloudFrontKeyValueStoreRegistry(),
    } = properties;
    this.accountId = accountId;
    this.cloudFrontFunctions = cloudFrontFunctions;
    this.authorizer = new CreateFunctionAuthorizer({
      accountId,
      iam,
    });
    this.background = background;
    this.keyValueStores = keyValueStores;
  }

  /**
   * Create a sim CloudFront Function.
   */
  async handle(
    command: SimCreateFunctionCommand,
    options?: CreateFunctionCommandHandlerOptions,
  ): Promise<SimCreateFunctionCommandOutput> {
    assertDefined(command.input.Name, "CreateFunctionCommand.input.Name");
    assertDefined(
      command.input.FunctionCode,
      "CreateFunctionCommand.input.FunctionCode",
    );

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorize(command.input.Name, options?.caller);

    const functionName = command.input.Name as SimCloudFrontFunctionName;

    if (this.cloudFrontFunctions.has(functionName)) {
      throw new SimCloudFrontFunctionAlreadyExists(
        `A sim CloudFront Function named ${functionName} already exists. ` +
          `Change it with UpdateFunction.`,
      );
    }

    const version = simCfFunctionVersion({
      functionName,
      functionCode: command.input.FunctionCode,
      functionConfig: command.input.FunctionConfig,
      keyValueStores: this.keyValueStores,
      createdTime: this.background.now(),
    });
    const simCff = new SimCloudFrontFunction({
      name: functionName,
      accountId: this.accountId,
      version,
    });

    this.cloudFrontFunctions.set(simCff.name, simCff);

    // New CFF becomes available async in background.
    this.background.schedule(() => simCff.versions.publishCreated(version));

    return {
      $metadata: {},
      ETag: version.config.etag,
      Location: `https://cloudfront.amazonaws.com/2020-05-31/function/${simCff.arn}`,
      FunctionSummary: simCfFunctionSummary(simCff, "DEVELOPMENT"),
      FunctionMetadata: {
        FunctionARN: simCff.arn,
      },
    };
  }
}
