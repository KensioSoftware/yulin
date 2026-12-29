import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { simCfInvalidationSummary } from "../../invalidation/sim-cf-invalidation-view.js";
import { simCfPage, simCfPageView } from "../sim-cf-page.js";
import type { SimCfInvalidationAccess } from "./sim-cf-invalidation-access.js";
import type {
  SimListInvalidationsCommand,
  SimListInvalidationsCommandOutput,
} from "./sim-cf-invalidation-command.types.js";

/**
 * Simulated CloudFront ListInvalidations command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/ListInvalidationsCommand/
 */
export class SimCfListInvalidations {
  private static readonly action = "cloudfront:ListInvalidations";

  constructor(private readonly access: SimCfInvalidationAccess) {}

  /**
   * List a Distribution's invalidations, most recently created first.
   *
   * An invalidation created between two pages is newer than the marker, and
   * leaves the pages after it alone.
   */
  async handle(
    command: SimListInvalidationsCommand,
    options?: { readonly caller?: SimAwsCaller },
  ): Promise<SimListInvalidationsCommandOutput> {
    await this.access.background.sequence();

    const distribution = this.access.authorizedDistribution(
      SimCfListInvalidations.action,
      command.input.DistributionId,
      options?.caller,
    );
    const page = simCfPage(
      distribution.invalidations.newestFirst(),
      (invalidation) => invalidation.invalidationId,
      command.input,
    );

    return {
      InvalidationList: {
        ...simCfPageView(command.input, page),
        Items: page.items.map((invalidation) =>
          simCfInvalidationSummary(invalidation),
        ),
      },
      $metadata: {},
    };
  }
}
