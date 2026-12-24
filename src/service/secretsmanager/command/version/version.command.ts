import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim Secrets Manager UpdateSecretVersionStage command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/UpdateSecretVersionStageCommand/
 */
export interface SimUpdateSecretVersionStageCommand {
  readonly input: SimUpdateSecretVersionStageCommandInput;
}

export interface SimUpdateSecretVersionStageCommandInput {
  readonly SecretId?: string | undefined;
  readonly VersionStage?: string | undefined;
  readonly MoveToVersionId?: string | undefined;
  readonly RemoveFromVersionId?: string | undefined;
}

export interface SimUpdateSecretVersionStageCommandOutput {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Secrets Manager ListSecretVersionIds command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/ListSecretVersionIdsCommand/
 */
export interface SimListSecretVersionIdsCommand {
  readonly input: SimListSecretVersionIdsCommandInput;
}

export interface SimListSecretVersionIdsCommandInput {
  readonly SecretId?: string | undefined;
  readonly IncludeDeprecated?: boolean | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimSecretsManagerVersionListEntry {
  readonly VersionId?: string | undefined;
  readonly VersionStages?: readonly string[] | undefined;
  readonly CreatedDate?: Date | undefined;
  readonly LastAccessedDate?: Date | undefined;
  readonly KmsKeyIds?: readonly string[] | undefined;
}

export interface SimListSecretVersionIdsCommandOutput {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly Versions?: readonly SimSecretsManagerVersionListEntry[] | undefined;
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
