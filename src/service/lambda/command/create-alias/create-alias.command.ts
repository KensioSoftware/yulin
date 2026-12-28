/**
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/lambda/command/CreateAliasCommand/
 */

import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimLambdaFunctionAliasConfiguration } from "../../function/version/sim-lambda-function-alias.js";
import type { SimLambdaAliasRoutingConfig } from "../../function/version/sim-lambda-alias-routing.js";

/**
 * Minimal structural sim Lambda CreateAlias command.
 */
export interface SimCreateAliasCommand {
  readonly input: SimCreateAliasCommandInput;
}

/**
 * Minimal structural sim Lambda CreateAlias input.
 *
 * `RoutingConfig` sends part of the alias's traffic to a second version.
 */
export interface SimCreateAliasCommandInput {
  readonly FunctionName?: string | undefined;
  readonly Name?: string | undefined;
  readonly FunctionVersion?: string | undefined;
  readonly Description?: string | undefined;
  readonly RoutingConfig?: SimLambdaAliasRoutingConfig | undefined;
}

/**
 * Minimal structural sim Lambda CreateAlias output.
 */
export interface SimCreateAliasCommandOutput extends SimLambdaFunctionAliasConfiguration {
  readonly $metadata: SimResponseMetadata;
}
