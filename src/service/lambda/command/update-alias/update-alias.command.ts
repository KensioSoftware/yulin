/**
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/lambda/command/UpdateAliasCommand/
 */

import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimLambdaFunctionAliasConfiguration } from "../../function/version/sim-lambda-function-alias.js";
import type { SimLambdaAliasRoutingConfig } from "../../function/version/sim-lambda-alias-routing.js";

/**
 * Minimal structural sim Lambda UpdateAlias command.
 */
export interface SimUpdateAliasCommand {
  readonly input: SimUpdateAliasCommandInput;
}

/**
 * Minimal structural sim Lambda UpdateAlias input.
 *
 * An omitted member leaves that part of the alias as it is. A `RevisionId`
 * updates only an alias still at that revision. An empty `RoutingConfig` stops
 * the alias splitting its traffic.
 */
export interface SimUpdateAliasCommandInput {
  readonly FunctionName?: string | undefined;
  readonly Name?: string | undefined;
  readonly FunctionVersion?: string | undefined;
  readonly Description?: string | undefined;
  readonly RoutingConfig?: SimLambdaAliasRoutingConfig | undefined;
  readonly RevisionId?: string | undefined;
}

/**
 * Minimal structural sim Lambda UpdateAlias output.
 */
export interface SimUpdateAliasCommandOutput extends SimLambdaFunctionAliasConfiguration {
  readonly $metadata: SimResponseMetadata;
}
