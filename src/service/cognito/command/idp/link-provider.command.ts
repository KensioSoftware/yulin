import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * A user named by a provider and a value, as `AdminLinkProviderForUser` names
 * both of its users.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ProviderUserIdentifierType.html
 */
export interface SimCognitoProviderUserIdentifierType {
  readonly ProviderName?: string | undefined;
  readonly ProviderAttributeName?: string | undefined;
  readonly ProviderAttributeValue?: string | undefined;
}

/**
 * The AdminLinkProviderForUser inputs.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminLinkProviderForUser.html
 */
export interface SimAdminLinkProviderForUserCommandInput {
  readonly UserPoolId?: string | undefined;
  readonly DestinationUser?: SimCognitoProviderUserIdentifierType | undefined;
  readonly SourceUser?: SimCognitoProviderUserIdentifierType | undefined;
}

/**
 * Minimal structural sim Cognito AdminLinkProviderForUser command.
 */
export interface SimAdminLinkProviderForUserCommand {
  readonly input: SimAdminLinkProviderForUserCommandInput;
}

export interface SimAdminLinkProviderForUserCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
