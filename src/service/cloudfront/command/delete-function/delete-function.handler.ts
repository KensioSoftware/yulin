import type { CommandHandler } from "../../../../command/command-handler.js";
import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../../../util/background/background.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import {
  SimIamAllowAllAuth,
  type SimIamInterServiceAuthZ,
} from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimCloudFrontFunctionName } from "../../cff/sim-cloudfront-function.js";
import { assertSimCfFunctionNotInUse } from "../../distribution/sim-cf-distributions-using-function.js";
import type {
  SimCloudFrontDistribution,
  SimCloudFrontDistributionId,
} from "../../distribution/sim-cloudfront-distribution.js";
import { simCfFunctionInStage } from "../function/sim-cf-function-lookup.js";
import { assertSimCfIfMatch } from "../sim-cf-if-match.js";
import type { SimCloudFrontFunctionMap } from "../create-function/create-function.handler.js";
import { DeleteFunctionAuthorizer } from "./delete-function-authorizer.js";
import type {
  SimDeleteFunctionCommand,
  SimDeleteFunctionCommandOutput,
} from "./delete-function.command.js";

type SimCfFunctionDistributions = ReadonlyMap<
  SimCloudFrontDistributionId,
  SimCloudFrontDistribution
>;

interface DeleteFunctionCommandHandlerProperties {
  readonly accountId: SimAwsAccountId;
  readonly cloudFrontFunctions: SimCloudFrontFunctionMap;
  readonly distributions?: SimCfFunctionDistributions;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;
}

export interface DeleteFunctionCommandHandlerOptions {
  /**
   * Delete a Function a Distribution still runs.
   *
   * A Stack update replaces a changed Function where CloudFormation changes it
   * in place. The new one takes the ARN a Distribution elsewhere holds.
   */
  readonly evenInUse?: boolean;
  readonly caller?: SimAwsCaller;
}

/**
 * CloudFront DeleteFunctionCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/DeleteFunctionCommand/
 */
export class DeleteFunctionCommandHandler implements CommandHandler<
  SimDeleteFunctionCommand,
  SimDeleteFunctionCommandOutput
> {
  private readonly cloudFrontFunctions: SimCloudFrontFunctionMap;
  private readonly distributions: SimCfFunctionDistributions;
  private readonly authorizer: DeleteFunctionAuthorizer;
  private readonly background: BackgroundScheduler;

  constructor(properties: DeleteFunctionCommandHandlerProperties) {
    const {
      accountId,
      cloudFrontFunctions,
      distributions = new Map(),
      iam = new SimIamAllowAllAuth(),
      background = new BackgroundTasks(),
    } = properties;

    this.cloudFrontFunctions = cloudFrontFunctions;
    this.distributions = distributions;
    this.authorizer = new DeleteFunctionAuthorizer({ accountId, iam });
    this.background = background;
  }

  /**
   * Handle deleting a CloudFront Function.
   *
   * CloudFront refuses one a cache Behavior still runs. The caller updates the
   * Distribution to drop the association first.
   */
  async handle(
    command: SimDeleteFunctionCommand,
    options?: DeleteFunctionCommandHandlerOptions,
  ): Promise<SimDeleteFunctionCommandOutput> {
    assertDefined(command.input.Name, "DeleteFunctionCommand.input.Name");
    const functionName = command.input.Name as SimCloudFrontFunctionName;

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorize(functionName, options?.caller);

    const { cloudFrontFunction, version } = simCfFunctionInStage(
      this.cloudFrontFunctions,
      functionName,
      "DEVELOPMENT",
    );

    assertSimCfIfMatch(
      `sim CloudFront Function ${functionName}`,
      command.input.IfMatch,
      version.config.etag,
    );

    if (options?.evenInUse !== true) {
      assertSimCfFunctionNotInUse(this.distributions, cloudFrontFunction);
    }

    this.cloudFrontFunctions.delete(functionName);

    return { $metadata: { httpStatusCode: 204 } };
  }
}
