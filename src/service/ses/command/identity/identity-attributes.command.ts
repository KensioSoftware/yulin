import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type {
  SimSesDkimSigningAttributes,
  SimSesDkimStatusValue,
} from "./identity.command.js";

/**
 * Minimal structural sim SES v2 PutEmailIdentityDkimAttributes command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutEmailIdentityDkimAttributesCommand/
 */
export interface SimPutEmailIdentityDkimAttributesCommand {
  readonly input: {
    readonly EmailIdentity?: string | undefined;
    readonly SigningEnabled?: boolean | undefined;
  };
}

/**
 * Minimal structural sim SES v2 PutEmailIdentityDkimSigningAttributes command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutEmailIdentityDkimSigningAttributesCommand/
 */
export interface SimPutEmailIdentityDkimSigningAttributesCommand {
  readonly input: SimPutEmailIdentityDkimSigningAttributesCommandInput;
}

export interface SimPutEmailIdentityDkimSigningAttributesCommandInput {
  readonly EmailIdentity?: string | undefined;
  readonly SigningAttributesOrigin?: string | undefined;
  readonly SigningAttributes?: SimSesDkimSigningAttributes | undefined;
}

export interface SimPutEmailIdentityDkimSigningAttributesCommandOutput {
  readonly DkimStatus?: SimSesDkimStatusValue | undefined;
  readonly DkimTokens?: readonly string[] | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SES v2 PutEmailIdentityMailFromAttributes command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutEmailIdentityMailFromAttributesCommand/
 */
export interface SimPutEmailIdentityMailFromAttributesCommand {
  readonly input: {
    readonly EmailIdentity?: string | undefined;
    readonly MailFromDomain?: string | undefined;
    readonly BehaviorOnMxFailure?: string | undefined;
  };
}

/**
 * Minimal structural sim SES v2 PutEmailIdentityFeedbackAttributes command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutEmailIdentityFeedbackAttributesCommand/
 */
export interface SimPutEmailIdentityFeedbackAttributesCommand {
  readonly input: {
    readonly EmailIdentity?: string | undefined;
    readonly EmailForwardingEnabled?: boolean | undefined;
  };
}

/**
 * Minimal structural sim SES v2 PutEmailIdentityConfigurationSetAttributes command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutEmailIdentityConfigurationSetAttributesCommand/
 */
export interface SimPutEmailIdentityConfigurationSetAttributesCommand {
  readonly input: {
    readonly EmailIdentity?: string | undefined;
    readonly ConfigurationSetName?: string | undefined;
  };
}

/** What the commands that change an identity and report nothing answer with. */
export interface SimPutEmailIdentityAttributesCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
