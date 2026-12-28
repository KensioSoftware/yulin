import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * The GetClientToken inputs this simulation reads.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_GetClientToken.html
 */
export interface SimGetClientTokenCommandInput {
  readonly ClientId?: string | undefined;
  readonly Secret?: string | undefined;
  readonly Scopes?: readonly string[] | undefined;
  readonly ClientMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * Minimal structural sim Cognito GetClientToken command.
 */
export interface SimGetClientTokenCommand {
  readonly input: SimGetClientTokenCommandInput;
}

/**
 * The access token an application got for itself.
 */
export interface SimCognitoClientAuthenticationResultType {
  readonly AccessToken?: string | undefined;
  readonly ExpiresIn?: number | undefined;
  readonly TokenType?: string | undefined;
}

export interface SimGetClientTokenCommandOutput {
  readonly ClientAuthenticationResult?:
    | SimCognitoClientAuthenticationResultType
    | undefined;
  readonly $metadata: SimResponseMetadata;
}
