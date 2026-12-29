import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimHttpApiCorsConfiguration } from "../../api/cors/sim-http-api-cors.type.js";
import type { SimHttpApiView } from "../../api/sim-http-api-view.js";

/**
 * Minimal structural sim API Gateway v2 CreateApi command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/CreateApiCommand/
 */
export interface SimCreateApiCommand {
  readonly input: SimCreateApiCommandInput;
}

export interface SimCreateApiCommandInput {
  readonly Name?: string | undefined;
  readonly ProtocolType?: string | undefined;
  readonly Description?: string | undefined;
  readonly DisableExecuteApiEndpoint?: boolean | undefined;
  readonly RouteSelectionExpression?: string | undefined;
  readonly CorsConfiguration?: SimHttpApiCorsConfiguration | undefined;
}

export interface SimCreateApiCommandOutput extends SimHttpApiView {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 ImportApi command.
 *
 * `Basepath` is declared so a caller asking for one is refused by name rather
 * than turned away by the type system with nothing to read.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/ImportApiCommand/
 */
export interface SimImportApiCommand {
  readonly input: SimImportApiCommandInput;
}

export interface SimImportApiCommandInput {
  readonly Body?: string | undefined;
  readonly FailOnWarnings?: boolean | undefined;
  readonly Basepath?: string | undefined;
}

export interface SimImportApiCommandOutput extends SimHttpApiView {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 GetApi command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/GetApiCommand/
 */
export interface SimGetApiCommand {
  readonly input: SimGetApiCommandInput;
}

export interface SimGetApiCommandInput {
  readonly ApiId?: string | undefined;
}

export interface SimGetApiCommandOutput extends SimHttpApiView {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 GetApis command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/GetApisCommand/
 */
export interface SimGetApisCommand {
  readonly input: SimGetApisCommandInput;
}

export interface SimGetApisCommandInput {
  readonly MaxResults?: string | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimGetApisCommandOutput {
  readonly Items: readonly SimHttpApiView[];
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 DeleteApi command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/DeleteApiCommand/
 */
export interface SimDeleteApiCommand {
  readonly input: SimDeleteApiCommandInput;
}

export interface SimDeleteApiCommandInput {
  readonly ApiId?: string | undefined;
}

export interface SimDeleteApiCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 UpdateApi command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/UpdateApiCommand/
 */
export interface SimUpdateApiCommand {
  readonly input: SimUpdateApiCommandInput;
}

export interface SimUpdateApiCommandInput {
  readonly ApiId?: string | undefined;
  readonly Name?: string | undefined;
  readonly Description?: string | undefined;
  readonly DisableExecuteApiEndpoint?: boolean | undefined;
  readonly RouteSelectionExpression?: string | undefined;
  readonly CorsConfiguration?: SimHttpApiCorsConfiguration | undefined;
}

export interface SimUpdateApiCommandOutput extends SimHttpApiView {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim API Gateway v2 DeleteCorsConfiguration command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/apigatewayv2/command/DeleteCorsConfigurationCommand/
 */
export interface SimDeleteCorsConfigurationCommand {
  readonly input: SimDeleteCorsConfigurationCommandInput;
}

export interface SimDeleteCorsConfigurationCommandInput {
  readonly ApiId?: string | undefined;
}

export interface SimDeleteCorsConfigurationCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
