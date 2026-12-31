import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimSsmParameterInlinePolicy } from "./parameter.command.js";

/**
 * One version of a parameter as GetParameterHistory reports it.
 *
 * https://docs.aws.amazon.com/systems-manager/latest/APIReference/API_ParameterHistory.html
 */
export interface SimSsmParameterHistory {
  readonly AllowedPattern?: string | undefined;
  readonly DataType?: string | undefined;
  readonly Description?: string | undefined;
  readonly KeyId?: string | undefined;
  readonly Labels?: readonly string[] | undefined;
  readonly LastModifiedDate?: Date | undefined;
  readonly LastModifiedUser?: string | undefined;
  readonly Name?: string | undefined;
  readonly Policies?: readonly SimSsmParameterInlinePolicy[] | undefined;
  readonly Tier?: string | undefined;
  readonly Type?: string | undefined;
  readonly Value?: string | undefined;
  readonly Version?: number | undefined;
}

/**
 * Minimal structural sim SSM GetParameterHistory command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ssm/command/GetParameterHistoryCommand/
 */
export interface SimGetParameterHistoryCommand {
  readonly input: SimGetParameterHistoryCommandInput;
}

export interface SimGetParameterHistoryCommandInput {
  readonly Name?: string | undefined;
  readonly WithDecryption?: boolean | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimGetParameterHistoryCommandOutput {
  readonly Parameters?: readonly SimSsmParameterHistory[] | undefined;
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
