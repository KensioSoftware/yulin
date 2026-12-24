import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim Secrets Manager GetRandomPassword command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/secrets-manager/command/GetRandomPasswordCommand/
 */
export interface SimGetRandomPasswordCommand {
  readonly input?: SimGetRandomPasswordCommandInput | undefined;
}

export interface SimGetRandomPasswordCommandInput {
  readonly PasswordLength?: number | undefined;
  readonly ExcludeCharacters?: string | undefined;
  readonly ExcludeNumbers?: boolean | undefined;
  readonly ExcludePunctuation?: boolean | undefined;
  readonly ExcludeUppercase?: boolean | undefined;
  readonly ExcludeLowercase?: boolean | undefined;
  readonly IncludeSpace?: boolean | undefined;
  readonly RequireEachIncludedType?: boolean | undefined;
}

export interface SimGetRandomPasswordCommandOutput {
  readonly RandomPassword?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
