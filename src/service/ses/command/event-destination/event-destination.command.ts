import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * What an event destination publishes and where to, as a request carries it.
 *
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_EventDestinationDefinition.html
 */
export interface SimSesEventDestinationDefinition {
  readonly Enabled?: boolean | undefined;
  readonly MatchingEventTypes?: readonly string[] | undefined;
  readonly SnsDestination?: SimSesSnsDestination | undefined;
  readonly EventBridgeDestination?: SimSesEventBridgeDestination | undefined;
  readonly KinesisFirehoseDestination?: SimSesFirehoseDestination | undefined;
  readonly CloudWatchDestination?: SimSesCloudWatchDestination | undefined;
  readonly PinpointDestination?: object | undefined;
}

export interface SimSesSnsDestination {
  readonly TopicArn?: string | undefined;
}

export interface SimSesEventBridgeDestination {
  readonly EventBusArn?: string | undefined;
}

export interface SimSesFirehoseDestination {
  readonly IamRoleArn?: string | undefined;
  readonly DeliveryStreamArn?: string | undefined;
}

export interface SimSesCloudWatchDestination {
  readonly DimensionConfigurations?:
    | readonly SimSesCloudWatchDimensionConfiguration[]
    | undefined;
}

export interface SimSesCloudWatchDimensionConfiguration {
  readonly DimensionName?: string | undefined;
  readonly DimensionValueSource?: string | undefined;
  readonly DefaultDimensionValue?: string | undefined;
}

/** An event destination as it is reported, which adds the name it has. */
export interface SimSesReportedEventDestination extends SimSesEventDestinationDefinition {
  readonly Name?: string | undefined;
}

/**
 * Minimal structural sim SES v2 CreateConfigurationSetEventDestination command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/CreateConfigurationSetEventDestinationCommand/
 */
export interface SimCreateConfigurationSetEventDestinationCommand {
  readonly input: SimPutConfigurationSetEventDestinationInput;
}

/**
 * Minimal structural sim SES v2 UpdateConfigurationSetEventDestination command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/UpdateConfigurationSetEventDestinationCommand/
 */
export interface SimUpdateConfigurationSetEventDestinationCommand {
  readonly input: SimPutConfigurationSetEventDestinationInput;
}

/** What creating a destination takes, and what updating one takes too. */
export interface SimPutConfigurationSetEventDestinationInput {
  readonly ConfigurationSetName?: string | undefined;
  readonly EventDestinationName?: string | undefined;
  readonly EventDestination?: SimSesEventDestinationDefinition | undefined;
}

/**
 * Minimal structural sim SES v2 DeleteConfigurationSetEventDestination command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/DeleteConfigurationSetEventDestinationCommand/
 */
export interface SimDeleteConfigurationSetEventDestinationCommand {
  readonly input: {
    readonly ConfigurationSetName?: string | undefined;
    readonly EventDestinationName?: string | undefined;
  };
}

/**
 * Minimal structural sim SES v2 GetConfigurationSetEventDestinations command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sesv2/command/GetConfigurationSetEventDestinationsCommand/
 */
export interface SimGetConfigurationSetEventDestinationsCommand {
  readonly input: { readonly ConfigurationSetName?: string | undefined };
}

export interface SimGetConfigurationSetEventDestinationsCommandOutput {
  readonly EventDestinations?:
    | readonly SimSesReportedEventDestination[]
    | undefined;
  readonly $metadata: SimResponseMetadata;
}

/** What the commands that change a destination answer with. */
export interface SimSesEventDestinationChangeOutput {
  readonly $metadata: SimResponseMetadata;
}
