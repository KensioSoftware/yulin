import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimCloudFrontKeyValueStoreRegistry } from "../../key-value-store/sim-cf-key-value-store-registry.js";
import { assertSimCfIfMatch } from "../sim-cf-if-match.js";
import type { SimCfFunctionAccess } from "./sim-cf-function-access.js";
import { simCfFunctionSummary } from "./sim-cf-function-summary.js";
import { simCfFunctionVersion } from "./sim-cf-function-version.js";
import type {
  SimUpdateFunctionCommand,
  SimUpdateFunctionCommandOutput,
} from "./sim-cf-function-write.types.js";

/**
 * Simulated CloudFront UpdateFunction command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudfront/command/UpdateFunctionCommand/
 */
export class SimCfUpdateFunction {
  private static readonly action = "cloudfront:UpdateFunction";

  constructor(
    private readonly access: SimCfFunctionAccess,
    private readonly keyValueStores: SimCloudFrontKeyValueStoreRegistry,
  ) {}

  /**
   * Replace the DEVELOPMENT version of one sim CloudFront Function.
   *
   * A Distribution goes on running the LIVE version until PublishFunction.
   */
  async handle(
    command: SimUpdateFunctionCommand,
    options?: { readonly caller?: SimAwsCaller },
  ): Promise<SimUpdateFunctionCommandOutput> {
    const { Name: functionName, FunctionCode: functionCode } = command.input;
    assertDefined(functionName, "UpdateFunctionCommand.input.Name");
    assertDefined(functionCode, "UpdateFunctionCommand.input.FunctionCode");

    await this.access.background.sequence();

    const { cloudFrontFunction, version: current } =
      this.access.authorizedByName(
        SimCfUpdateFunction.action,
        functionName,
        "DEVELOPMENT",
        options?.caller,
      );

    assertSimCfIfMatch(
      `sim CloudFront Function ${functionName}`,
      command.input.IfMatch,
      current.config.etag,
    );

    const version = simCfFunctionVersion({
      functionName,
      functionCode,
      functionConfig: command.input.FunctionConfig,
      keyValueStores: this.keyValueStores,
      createdTime: current.config.createdTime,
      lastModifiedTime: this.access.background.now(),
    });

    cloudFrontFunction.versions.update(version);

    return {
      $metadata: {},
      FunctionSummary: simCfFunctionSummary(cloudFrontFunction, "DEVELOPMENT"),
      ETag: version.config.etag,
    };
  }
}
