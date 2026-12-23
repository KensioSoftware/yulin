import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimListSecretsFilter } from "../secret/secret.command.js";

/**
 * Minimal structural sim Secrets Manager GetSecretValue command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/GetSecretValueCommand/
 */
export interface SimGetSecretValueCommand {
  readonly input: SimGetSecretValueCommandInput;
}

export interface SimGetSecretValueCommandInput {
  readonly SecretId?: string | undefined;
  readonly VersionId?: string | undefined;
  readonly VersionStage?: string | undefined;
}

/**
 * One secret's value, as GetSecretValue and BatchGetSecretValue report it.
 */
export interface SimSecretsManagerSecretValueEntry {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly VersionId?: string | undefined;
  readonly SecretString?: string | undefined;
  readonly SecretBinary?: Uint8Array | undefined;
  readonly VersionStages?: readonly string[] | undefined;
  readonly CreatedDate?: Date | undefined;
}

export interface SimGetSecretValueCommandOutput extends SimSecretsManagerSecretValueEntry {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Secrets Manager PutSecretValue command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/PutSecretValueCommand/
 */
export interface SimPutSecretValueCommand {
  readonly input: SimPutSecretValueCommandInput;
}

export interface SimPutSecretValueCommandInput {
  readonly SecretId?: string | undefined;
  readonly SecretString?: string | undefined;
  readonly SecretBinary?: Uint8Array | undefined;
  readonly ClientRequestToken?: string | undefined;
  readonly VersionStages?: readonly string[] | undefined;
  readonly RotationToken?: string | undefined;
}

export interface SimPutSecretValueCommandOutput {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly VersionId?: string | undefined;
  readonly VersionStages?: readonly string[] | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Secrets Manager BatchGetSecretValue command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/BatchGetSecretValueCommand/
 */
export interface SimBatchGetSecretValueCommand {
  readonly input: SimBatchGetSecretValueCommandInput;
}

export interface SimBatchGetSecretValueCommandInput {
  readonly SecretIdList?: readonly string[] | undefined;
  readonly Filters?: readonly SimListSecretsFilter[] | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimSecretsManagerBatchError {
  readonly SecretId?: string | undefined;
  readonly ErrorCode?: string | undefined;
  readonly Message?: string | undefined;
}

export interface SimBatchGetSecretValueCommandOutput {
  readonly SecretValues?:
    | readonly SimSecretsManagerSecretValueEntry[]
    | undefined;
  readonly Errors?: readonly SimSecretsManagerBatchError[] | undefined;
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
