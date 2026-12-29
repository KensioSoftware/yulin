import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { assertSimCfIfMatch } from "../sim-cf-if-match.js";
import type { SimCfFunctionAccess } from "./sim-cf-function-access.js";
import { simCfFunctionSummary } from "./sim-cf-function-summary.js";
import type {
  SimPublishFunctionCommand,
  SimPublishFunctionCommandOutput,
} from "./sim-cf-function-write.types.js";

/**
 * Simulated CloudFront PublishFunction command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/PublishFunctionCommand/
 */
export class SimCfPublishFunction {
  private static readonly action = "cloudfront:PublishFunction";

  constructor(private readonly access: SimCfFunctionAccess) {}

  /**
   * Copy one sim CloudFront Function's DEVELOPMENT version to LIVE.
   */
  async handle(
    command: SimPublishFunctionCommand,
    options?: { readonly caller?: SimAwsCaller },
  ): Promise<SimPublishFunctionCommandOutput> {
    const { Name: functionName } = command.input;
    assertDefined(functionName, "PublishFunctionCommand.input.Name");

    await this.access.background.sequence();

    const { cloudFrontFunction, version } = this.access.authorizedByName(
      SimCfPublishFunction.action,
      functionName,
      "DEVELOPMENT",
      options?.caller,
    );

    assertSimCfIfMatch(
      `sim CloudFront Function ${functionName}`,
      command.input.IfMatch,
      version.config.etag,
    );

    await cloudFrontFunction.publish();

    return {
      $metadata: {},
      FunctionSummary: simCfFunctionSummary(cloudFrontFunction, "LIVE"),
    };
  }
}
