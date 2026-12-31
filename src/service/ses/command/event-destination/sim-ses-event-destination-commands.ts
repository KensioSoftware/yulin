import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimIamPassRoleAuthorizer } from "../../../iam/authorize/pass-role/sim-iam-pass-role-authorizer.js";
import type {
  SimSesEventDestination,
  SimSesEventDestinationSettings,
} from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import type { SimSesEventDestinationStore } from "../../configuration-set/event-destination/sim-ses-event-destination-store.js";
import {
  requiredSimSesConfigurationSetName,
  type SimSesConfigurationSetStore,
} from "../../configuration-set/sim-ses-configuration-set-store.js";
import type { SimSesAuthorizer } from "../authorize/sim-ses-authorizer.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimCreateConfigurationSetEventDestinationCommand,
  SimDeleteConfigurationSetEventDestinationCommand,
  SimGetConfigurationSetEventDestinationsCommand,
  SimGetConfigurationSetEventDestinationsCommandOutput,
  SimPutConfigurationSetEventDestinationInput,
  SimSesEventDestinationChangeOutput,
  SimSesReportedEventDestination,
  SimUpdateConfigurationSetEventDestinationCommand,
} from "./event-destination.command.js";
import {
  requiredSimSesEventDestinationName,
  type SimSesEventDestinationReader,
} from "./sim-ses-event-destination-reader.js";

interface SimSesEventDestinationCommandsProperties {
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly authorizer: SimSesAuthorizer;
  readonly passRole: SimIamPassRoleAuthorizer;
  readonly reader: SimSesEventDestinationReader;
}

/**
 * The commands that give a configuration set its event destinations.
 *
 * Each authorizes against the configuration set, since an event destination
 * has no ARN of its own. A Firehose destination names a role for SES to
 * assume, and needs `iam:PassRole` on it as well.
 */
export class SimSesEventDestinationCommands {
  readonly #configurationSets: SimSesConfigurationSetStore;
  readonly #authorizer: SimSesAuthorizer;
  readonly #passRole: SimIamPassRoleAuthorizer;
  readonly #reader: SimSesEventDestinationReader;

  constructor(properties: SimSesEventDestinationCommandsProperties) {
    this.#configurationSets = properties.configurationSets;
    this.#authorizer = properties.authorizer;
    this.#passRole = properties.passRole;
    this.#reader = properties.reader;
  }

  createConfigurationSetEventDestination(
    command: SimCreateConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): SimSesEventDestinationChangeOutput {
    const { input } = command;
    const destinations = this.destinations(
      "ses:CreateConfigurationSetEventDestination",
      input,
      options,
    );

    destinations.create(
      requiredSimSesEventDestinationName(input.EventDestinationName),
      this.settings(input, options?.caller),
    );

    return { $metadata: {} };
  }

  updateConfigurationSetEventDestination(
    command: SimUpdateConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): SimSesEventDestinationChangeOutput {
    const { input } = command;
    const destinations = this.destinations(
      "ses:UpdateConfigurationSetEventDestination",
      input,
      options,
    );

    destinations.update(
      requiredSimSesEventDestinationName(input.EventDestinationName),
      this.settings(input, options?.caller),
    );

    return { $metadata: {} };
  }

  deleteConfigurationSetEventDestination(
    command: SimDeleteConfigurationSetEventDestinationCommand,
    options?: SimSesRequestOptions,
  ): SimSesEventDestinationChangeOutput {
    const { input } = command;
    const destinations = this.destinations(
      "ses:DeleteConfigurationSetEventDestination",
      input,
      options,
    );

    destinations.delete(
      requiredSimSesEventDestinationName(input.EventDestinationName),
    );

    return { $metadata: {} };
  }

  getConfigurationSetEventDestinations(
    command: SimGetConfigurationSetEventDestinationsCommand,
    options?: SimSesRequestOptions,
  ): SimGetConfigurationSetEventDestinationsCommandOutput {
    const destinations = this.destinations(
      "ses:GetConfigurationSetEventDestinations",
      command.input,
      options,
    );

    return {
      $metadata: {},
      EventDestinations: destinations.all.map((destination) =>
        reported(destination),
      ),
    };
  }

  /**
   * The destinations of the set a request names, once the caller may act on it.
   */
  private destinations(
    action: string,
    input: { readonly ConfigurationSetName?: string | undefined },
    options: SimSesRequestOptions | undefined,
  ): SimSesEventDestinationStore {
    const configurationSetName = requiredSimSesConfigurationSetName(
      input.ConfigurationSetName,
    );

    this.#authorizer.authorizeConfigurationSet(
      action,
      configurationSetName,
      options?.caller,
    );

    return this.#configurationSets.require(configurationSetName)
      .eventDestinations;
  }

  private settings(
    input: SimPutConfigurationSetEventDestinationInput,
    caller: SimAwsCaller | undefined,
  ): SimSesEventDestinationSettings {
    const settings = this.#reader.read(input.EventDestination);

    if (settings.target.kind === "firehose") {
      this.#passRole.authorize(settings.target.iamRoleArn, caller);
    }

    return settings;
  }
}

function reported(
  destination: SimSesEventDestination,
): SimSesReportedEventDestination {
  return {
    Name: destination.name,
    Enabled: destination.enabled,
    MatchingEventTypes: destination.matchingEventTypes,
    ...reportedTarget(destination),
  };
}

function reportedTarget(
  destination: SimSesEventDestination,
): SimSesReportedEventDestination {
  const { target } = destination;

  switch (target.kind) {
    case "sns": {
      return { SnsDestination: { TopicArn: target.topicArn } };
    }
    case "eventBridge": {
      return { EventBridgeDestination: { EventBusArn: target.eventBusArn } };
    }
    case "firehose": {
      return {
        KinesisFirehoseDestination: {
          DeliveryStreamArn: target.deliveryStreamArn,
          IamRoleArn: target.iamRoleArn,
        },
      };
    }
    case "cloudWatch": {
      return {
        CloudWatchDestination: {
          DimensionConfigurations: target.dimensions.map((dimension) => ({
            DimensionName: dimension.name,
            DimensionValueSource: dimension.valueSource,
            DefaultDimensionValue: dimension.defaultValue,
          })),
        },
      };
    }
  }
}
