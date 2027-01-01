import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type {
  SimSesDeliveryOptions,
  SimSesReputationOptions,
  SimSesSendingOptions,
  SimSesSuppressionOptions,
} from "./configuration-set.command.js";

interface SimSesNamedConfigurationSet {
  readonly ConfigurationSetName?: string | undefined;
}

/**
 * Minimal structural sim SES v2 PutConfigurationSetSuppressionOptions command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutConfigurationSetSuppressionOptionsCommand/
 */
export interface SimPutConfigurationSetSuppressionOptionsCommand {
  readonly input: SimSesNamedConfigurationSet & SimSesSuppressionOptions;
}

/**
 * Minimal structural sim SES v2 PutConfigurationSetSendingOptions command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutConfigurationSetSendingOptionsCommand/
 */
export interface SimPutConfigurationSetSendingOptionsCommand {
  readonly input: SimSesNamedConfigurationSet & SimSesSendingOptions;
}

/**
 * Minimal structural sim SES v2 PutConfigurationSetDeliveryOptions command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutConfigurationSetDeliveryOptionsCommand/
 */
export interface SimPutConfigurationSetDeliveryOptionsCommand {
  readonly input: SimSesNamedConfigurationSet & SimSesDeliveryOptions;
}

/**
 * Minimal structural sim SES v2 PutConfigurationSetReputationOptions command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/PutConfigurationSetReputationOptionsCommand/
 */
export interface SimPutConfigurationSetReputationOptionsCommand {
  readonly input: SimSesNamedConfigurationSet & SimSesReputationOptions;
}

/** What each command that changes a set's options answers with. */
export interface SimPutConfigurationSetOptionsCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
