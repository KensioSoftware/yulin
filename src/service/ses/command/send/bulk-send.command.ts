import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type {
  SimSesDestination,
  SimSesMessageHeaderInput,
  SimSesMessageTagInput,
  SimSesTemplate,
} from "./send.command.js";

/**
 * Minimal structural sim SES v2 SendBulkEmail command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/SendBulkEmailCommand/
 */
export interface SimSendBulkEmailCommand {
  readonly input: SimSendBulkEmailCommandInput;
}

export interface SimSendBulkEmailCommandInput {
  readonly FromEmailAddress?: string | undefined;
  readonly FromEmailAddressIdentityArn?: string | undefined;
  readonly ReplyToAddresses?: readonly string[] | undefined;
  readonly FeedbackForwardingEmailAddress?: string | undefined;
  readonly FeedbackForwardingEmailAddressIdentityArn?: string | undefined;
  readonly DefaultEmailTags?: readonly SimSesMessageTagInput[] | undefined;
  readonly DefaultContent?: SimSesBulkEmailContent | undefined;
  readonly BulkEmailEntries?: readonly SimSesBulkEmailEntry[] | undefined;
  readonly ConfigurationSetName?: string | undefined;
  readonly EndpointId?: string | undefined;
  readonly TenantName?: string | undefined;
}

export interface SimSesBulkEmailContent {
  readonly Template?: SimSesTemplate | undefined;
}

/** One destination of a bulk send, and what is different about its message. */
export interface SimSesBulkEmailEntry {
  readonly Destination?: SimSesDestination | undefined;
  readonly ReplacementTags?: readonly SimSesMessageTagInput[] | undefined;
  readonly ReplacementEmailContent?: SimSesReplacementEmailContent | undefined;
  readonly ReplacementHeaders?: readonly SimSesMessageHeaderInput[] | undefined;
}

export interface SimSesReplacementEmailContent {
  readonly ReplacementTemplate?:
    | { readonly ReplacementTemplateData?: string | undefined }
    | undefined;
}

export type SimSesBulkEmailStatus =
  | "SUCCESS"
  | "MESSAGE_REJECTED"
  | "CONFIGURATION_SET_NOT_FOUND"
  | "TEMPLATE_NOT_FOUND"
  | "ACCOUNT_SENDING_PAUSED"
  | "CONFIGURATION_SET_SENDING_PAUSED"
  | "INVALID_PARAMETER";

export interface SimSesBulkEmailEntryResult {
  readonly Status?: SimSesBulkEmailStatus | undefined;
  readonly Error?: string | undefined;
  readonly MessageId?: string | undefined;
}

export interface SimSendBulkEmailCommandOutput {
  readonly BulkEmailEntryResults?:
    | readonly SimSesBulkEmailEntryResult[]
    | undefined;
  readonly $metadata: SimResponseMetadata;
}
