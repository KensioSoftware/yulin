import type { SimSesConfigurationSetStore } from "../../configuration-set/sim-ses-configuration-set-store.js";
import { requiredSimSesIdentityName } from "../../identity/sim-ses-identity-name.js";
import type { SimSesIdentitySettings } from "../../identity/sim-ses-identity-settings.js";
import type { SimSesIdentityStore } from "../../identity/sim-ses-identity-store.js";
import type { SimSesIdentity } from "../../identity/sim-ses-identity.js";
import type { SimSesAuthorizer } from "../authorize/sim-ses-authorizer.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimPutEmailIdentityAttributesCommandOutput,
  SimPutEmailIdentityConfigurationSetAttributesCommand,
  SimPutEmailIdentityDkimAttributesCommand,
  SimPutEmailIdentityDkimSigningAttributesCommand,
  SimPutEmailIdentityDkimSigningAttributesCommandOutput,
  SimPutEmailIdentityFeedbackAttributesCommand,
  SimPutEmailIdentityMailFromAttributesCommand,
} from "./identity-attributes.command.js";
import {
  readSimSesDkimSigning,
  readSimSesMailFrom,
} from "./sim-ses-identity-attribute-input.js";

interface SimSesIdentityAttributeCommandsProperties {
  readonly identities: SimSesIdentityStore;
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly authorizer: SimSesAuthorizer;
}

/**
 * The `Put` commands that change one group of an identity's attributes.
 */
export class SimSesIdentityAttributeCommands {
  readonly #identities: SimSesIdentityStore;
  readonly #configurationSets: SimSesConfigurationSetStore;
  readonly #authorizer: SimSesAuthorizer;

  constructor(properties: SimSesIdentityAttributeCommandsProperties) {
    this.#identities = properties.identities;
    this.#configurationSets = properties.configurationSets;
    this.#authorizer = properties.authorizer;
  }

  putEmailIdentityDkimAttributes(
    command: SimPutEmailIdentityDkimAttributesCommand,
    options?: SimSesRequestOptions,
  ): SimPutEmailIdentityAttributesCommandOutput {
    this.configure(
      "ses:PutEmailIdentityDkimAttributes",
      command.input,
      options,
      ({ settings }) => ({
        dkim: {
          ...settings.dkim,
          signingEnabled: command.input.SigningEnabled ?? false,
        },
      }),
    );

    return { $metadata: {} };
  }

  putEmailIdentityDkimSigningAttributes(
    command: SimPutEmailIdentityDkimSigningAttributesCommand,
    options?: SimSesRequestOptions,
  ): SimPutEmailIdentityDkimSigningAttributesCommandOutput {
    const identity = this.configure(
      "ses:PutEmailIdentityDkimSigningAttributes",
      command.input,
      options,
      () => ({ dkim: readSimSesDkimSigning(command.input) }),
    );

    return {
      $metadata: {},
      DkimStatus: identity.dkimStatus,
      DkimTokens: identity.dkimTokens,
    };
  }

  putEmailIdentityMailFromAttributes(
    command: SimPutEmailIdentityMailFromAttributesCommand,
    options?: SimSesRequestOptions,
  ): SimPutEmailIdentityAttributesCommandOutput {
    this.configure(
      "ses:PutEmailIdentityMailFromAttributes",
      command.input,
      options,
      (identity) => ({ mailFrom: readSimSesMailFrom(command.input, identity) }),
    );

    return { $metadata: {} };
  }

  putEmailIdentityFeedbackAttributes(
    command: SimPutEmailIdentityFeedbackAttributesCommand,
    options?: SimSesRequestOptions,
  ): SimPutEmailIdentityAttributesCommandOutput {
    this.configure(
      "ses:PutEmailIdentityFeedbackAttributes",
      command.input,
      options,
      () => ({
        feedbackForwardingEnabled:
          command.input.EmailForwardingEnabled ?? false,
      }),
    );

    return { $metadata: {} };
  }

  /**
   * Give an identity a default configuration set, or take the one it has away.
   *
   * IAM is asked about the configuration set as well as the identity.
   */
  putEmailIdentityConfigurationSetAttributes(
    command: SimPutEmailIdentityConfigurationSetAttributesCommand,
    options?: SimSesRequestOptions,
  ): SimPutEmailIdentityAttributesCommandOutput {
    const action = "ses:PutEmailIdentityConfigurationSetAttributes";
    const configurationSetName = command.input.ConfigurationSetName;

    if (configurationSetName !== undefined) {
      this.#authorizer.authorizeConfigurationSet(
        action,
        configurationSetName,
        options?.caller,
      );
    }

    this.configure(action, command.input, options, () => {
      if (configurationSetName !== undefined) {
        this.#configurationSets.require(configurationSetName);
      }

      return { configurationSetName };
    });

    return { $metadata: {} };
  }

  private configure(
    action: string,
    input: { readonly EmailIdentity?: string | undefined },
    options: SimSesRequestOptions | undefined,
    changed: (identity: SimSesIdentity) => Partial<SimSesIdentitySettings>,
  ): SimSesIdentity {
    const emailIdentity = requiredSimSesIdentityName(input.EmailIdentity);

    this.#authorizer.authorizeIdentity(action, emailIdentity, options?.caller);

    const identity = this.#identities.require(emailIdentity);

    identity.configure({ ...identity.settings, ...changed(identity) });

    return identity;
  }
}
