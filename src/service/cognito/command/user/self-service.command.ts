import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimCognitoCodeDeliveryDetailsType } from "../../user-pool/message/sim-cognito-code-delivery.js";
import type { SimCognitoAttributeType } from "../../user-pool/user/sim-cognito-user-attributes.js";

/**
 * What every operation a signed-in user performs on itself carries.
 */
interface SimCognitoSelfServiceCommandInput {
  readonly AccessToken?: string | undefined;
}

export interface SimUpdateUserAttributesCommandInput extends SimCognitoSelfServiceCommandInput {
  readonly UserAttributes?: readonly SimCognitoAttributeType[] | undefined;
  readonly ClientMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * Minimal structural sim Cognito UpdateUserAttributes command.
 */
export interface SimUpdateUserAttributesCommand {
  readonly input: SimUpdateUserAttributesCommandInput;
}

export interface SimUpdateUserAttributesCommandOutput {
  readonly CodeDeliveryDetailsList?:
    | SimCognitoCodeDeliveryDetailsType[]
    | undefined;
  readonly $metadata: SimResponseMetadata;
}

export interface SimDeleteUserAttributesCommandInput extends SimCognitoSelfServiceCommandInput {
  readonly UserAttributeNames?: readonly string[] | undefined;
}

/**
 * Minimal structural sim Cognito DeleteUserAttributes command.
 */
export interface SimDeleteUserAttributesCommand {
  readonly input: SimDeleteUserAttributesCommandInput;
}

export interface SimDeleteUserAttributesCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

export interface SimGetUserAttributeVerificationCodeCommandInput extends SimCognitoSelfServiceCommandInput {
  readonly AttributeName?: string | undefined;
  readonly ClientMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * Minimal structural sim Cognito GetUserAttributeVerificationCode command.
 */
export interface SimGetUserAttributeVerificationCodeCommand {
  readonly input: SimGetUserAttributeVerificationCodeCommandInput;
}

export interface SimGetUserAttributeVerificationCodeCommandOutput {
  readonly CodeDeliveryDetails?: SimCognitoCodeDeliveryDetailsType | undefined;
  readonly $metadata: SimResponseMetadata;
}

export interface SimVerifyUserAttributeCommandInput extends SimCognitoSelfServiceCommandInput {
  readonly AttributeName?: string | undefined;
  readonly Code?: string | undefined;
}

/**
 * Minimal structural sim Cognito VerifyUserAttribute command.
 */
export interface SimVerifyUserAttributeCommand {
  readonly input: SimVerifyUserAttributeCommandInput;
}

export interface SimVerifyUserAttributeCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

export interface SimChangePasswordCommandInput extends SimCognitoSelfServiceCommandInput {
  readonly PreviousPassword?: string | undefined;
  readonly ProposedPassword?: string | undefined;
}

/**
 * Minimal structural sim Cognito ChangePassword command.
 */
export interface SimChangePasswordCommand {
  readonly input: SimChangePasswordCommandInput;
}

export interface SimChangePasswordCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim Cognito DeleteUser command.
 */
export interface SimDeleteUserCommand {
  readonly input: SimCognitoSelfServiceCommandInput;
}

export interface SimDeleteUserCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
