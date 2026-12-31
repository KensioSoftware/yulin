import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim SSM LabelParameterVersion command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ssm/command/LabelParameterVersionCommand/
 */
export interface SimLabelParameterVersionCommand {
  readonly input: SimLabelParameterVersionCommandInput;
}

export interface SimLabelParameterVersionCommandInput {
  readonly Name?: string | undefined;
  readonly Labels?: readonly string[] | undefined;
  readonly ParameterVersion?: number | undefined;
}

export interface SimLabelParameterVersionCommandOutput {
  readonly InvalidLabels?: readonly string[] | undefined;
  readonly ParameterVersion?: number | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SSM UnlabelParameterVersion command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ssm/command/UnlabelParameterVersionCommand/
 */
export interface SimUnlabelParameterVersionCommand {
  readonly input: SimUnlabelParameterVersionCommandInput;
}

export interface SimUnlabelParameterVersionCommandInput {
  readonly Name?: string | undefined;
  readonly Labels?: readonly string[] | undefined;
  readonly ParameterVersion?: number | undefined;
}

export interface SimUnlabelParameterVersionCommandOutput {
  readonly InvalidLabels?: readonly string[] | undefined;
  readonly RemovedLabels?: readonly string[] | undefined;
  readonly $metadata: SimResponseMetadata;
}
