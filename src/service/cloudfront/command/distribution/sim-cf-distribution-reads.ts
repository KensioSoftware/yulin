import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type {
  SimCloudFrontDistribution,
  SimCloudFrontDistributionId,
} from "../../distribution/sim-cloudfront-distribution.js";
import { SimCloudFrontNoSuchDistribution } from "../../error/sim-cloudfront.error.js";
import { simCfAuthorize } from "../../sim-cf-authorize.js";
import { simCfPage, simCfPageView } from "../sim-cf-page.js";
import type {
  SimGetDistributionConfigCommand,
  SimGetDistributionConfigCommandOutput,
  SimListDistributionsCommand,
  SimListDistributionsCommandOutput,
} from "./sim-cf-distribution-read.types.js";
import { simCfDistributionSummary } from "./sim-cf-distribution-summary.js";

interface SimCfDistributionReadsProperties {
  readonly accountId: SimAwsAccountId;
  readonly distributions: ReadonlyMap<
    SimCloudFrontDistributionId,
    SimCloudFrontDistribution
  >;
  readonly iam: SimIamInterServiceAuthZ;
  readonly background: BackgroundScheduler;
}

interface DistributionReadOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The commands that read an Account's Distributions without changing one.
 */
export class SimCfDistributionReads {
  constructor(private readonly state: SimCfDistributionReadsProperties) {}

  /**
   * Handle a Get Distribution Config Command from the SDK.
   *
   * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/GetDistributionConfigCommand/
   */
  async getDistributionConfig(
    command: SimGetDistributionConfigCommand,
    options?: DistributionReadOptions,
  ): Promise<SimGetDistributionConfigCommandOutput> {
    const { Id: distributionId } = command.input;
    assertDefined(distributionId, "GetDistributionConfigCommand.input.Id");

    await this.state.background.sequence();

    this.authorize(
      "GetDistributionConfig",
      `arn:aws:cloudfront::${this.state.accountId}:distribution/${distributionId}`,
      options,
    );

    const distribution = this.state.distributions.get(
      distributionId as SimCloudFrontDistributionId,
    );

    if (distribution === undefined) {
      throw new SimCloudFrontNoSuchDistribution(
        `No sim CloudFront Distribution with ID ${distributionId}`,
      );
    }

    return {
      DistributionConfig: distribution.distributionConfig,
      ETag: distribution.etag,
      $metadata: {},
    };
  }

  /**
   * Handle a List Distributions Command from the SDK.
   *
   * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/ListDistributionsCommand/
   */
  async listDistributions(
    command: SimListDistributionsCommand,
    options?: DistributionReadOptions,
  ): Promise<SimListDistributionsCommandOutput> {
    await this.state.background.sequence();

    // ListDistributions has no resource-level permissions, and only a policy
    // granting it on every resource allows it.
    this.authorize("ListDistributions", "*", options);

    const page = simCfPage(
      this.state.distributions.values().toArray(),
      (distribution) => distribution.distributionId,
      command.input,
    );

    return {
      DistributionList: {
        ...simCfPageView(command.input, page),
        Items: page.items.map((item) => simCfDistributionSummary(item)),
      },
      $metadata: {},
    };
  }

  private authorize(
    operation: string,
    resource: string,
    options?: DistributionReadOptions,
  ): void {
    simCfAuthorize({
      iam: this.state.iam,
      action: `cloudfront:${operation}`,
      resource,
      caller: options?.caller,
    });
  }
}
