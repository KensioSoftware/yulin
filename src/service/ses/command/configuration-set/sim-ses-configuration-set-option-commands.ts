import {
  requiredSimSesConfigurationSetName,
  type SimSesConfigurationSetStore,
} from "../../configuration-set/sim-ses-configuration-set-store.js";
import type { SimSesConfigurationSetOptions } from "../../configuration-set/sim-ses-configuration-set.js";
import type { SimSesAuthorizer } from "../authorize/sim-ses-authorizer.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimPutConfigurationSetDeliveryOptionsCommand,
  SimPutConfigurationSetOptionsCommandOutput,
  SimPutConfigurationSetReputationOptionsCommand,
  SimPutConfigurationSetSendingOptionsCommand,
  SimPutConfigurationSetSuppressionOptionsCommand,
} from "./configuration-set-options.command.js";
import {
  readSimSesDeliveryOptions,
  readSimSesSuppressedReasons,
} from "./sim-ses-configuration-set-options.js";

interface SimSesConfigurationSetOptionCommandsProperties {
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly authorizer: SimSesAuthorizer;
}

/**
 * The `Put` commands that change one group of a configuration set's options.
 *
 * Each replaces its whole group. An option the request leaves out goes back to
 * its default.
 */
export class SimSesConfigurationSetOptionCommands {
  readonly #configurationSets: SimSesConfigurationSetStore;
  readonly #authorizer: SimSesAuthorizer;

  constructor(properties: SimSesConfigurationSetOptionCommandsProperties) {
    this.#configurationSets = properties.configurationSets;
    this.#authorizer = properties.authorizer;
  }

  putConfigurationSetSuppressionOptions(
    command: SimPutConfigurationSetSuppressionOptionsCommand,
    options?: SimSesRequestOptions,
  ): SimPutConfigurationSetOptionsCommandOutput {
    return this.configure(
      "ses:PutConfigurationSetSuppressionOptions",
      command.input,
      options,
      () => ({ suppressedReasons: readSimSesSuppressedReasons(command.input) }),
    );
  }

  putConfigurationSetSendingOptions(
    command: SimPutConfigurationSetSendingOptionsCommand,
    options?: SimSesRequestOptions,
  ): SimPutConfigurationSetOptionsCommandOutput {
    return this.configure(
      "ses:PutConfigurationSetSendingOptions",
      command.input,
      options,
      () => ({ sendingEnabled: command.input.SendingEnabled ?? false }),
    );
  }

  putConfigurationSetDeliveryOptions(
    command: SimPutConfigurationSetDeliveryOptionsCommand,
    options?: SimSesRequestOptions,
  ): SimPutConfigurationSetOptionsCommandOutput {
    return this.configure(
      "ses:PutConfigurationSetDeliveryOptions",
      command.input,
      options,
      () => ({ deliveryOptions: readSimSesDeliveryOptions(command.input) }),
    );
  }

  putConfigurationSetReputationOptions(
    command: SimPutConfigurationSetReputationOptionsCommand,
    options?: SimSesRequestOptions,
  ): SimPutConfigurationSetOptionsCommandOutput {
    return this.configure(
      "ses:PutConfigurationSetReputationOptions",
      command.input,
      options,
      () => ({
        reputationOptions: {
          reputationMetricsEnabled:
            command.input.ReputationMetricsEnabled ?? false,
        },
      }),
    );
  }

  private configure(
    action: string,
    input: { readonly ConfigurationSetName?: string | undefined },
    options: SimSesRequestOptions | undefined,
    changed: () => Partial<SimSesConfigurationSetOptions>,
  ): SimPutConfigurationSetOptionsCommandOutput {
    const configurationSetName = requiredSimSesConfigurationSetName(
      input.ConfigurationSetName,
    );

    this.#authorizer.authorizeConfigurationSet(
      action,
      configurationSetName,
      options?.caller,
    );
    this.#configurationSets.require(configurationSetName).configure(changed());

    return { $metadata: {} };
  }
}
