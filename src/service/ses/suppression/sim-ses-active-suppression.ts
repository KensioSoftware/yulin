import type { SimSesAccount } from "../account/sim-ses-account.js";
import type { SimSesConfigurationSetStore } from "../configuration-set/sim-ses-configuration-set-store.js";
import type { SimSesSuppressionReason } from "./sim-ses-suppression-reason.js";

interface SimSesActiveSuppressionProperties {
  readonly account: SimSesAccount;
  readonly configurationSets: SimSesConfigurationSetStore;
}

/**
 * Which suppression reasons apply to a message.
 *
 * A configuration set with `SuppressionOptions` of its own decides for the
 * messages sent through it, in place of the account.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html
 */
export class SimSesActiveSuppression {
  readonly #account: SimSesAccount;
  readonly #configurationSets: SimSesConfigurationSetStore;

  constructor(properties: SimSesActiveSuppressionProperties) {
    this.#account = properties.account;
    this.#configurationSets = properties.configurationSets;
  }

  appliesTo(
    configurationSetName: string | undefined,
    reason: SimSesSuppressionReason,
  ): boolean {
    const setReasons =
      configurationSetName === undefined
        ? undefined
        : this.#configurationSets.find(configurationSetName)?.suppressedReasons;

    return (
      setReasons?.includes(reason) ?? this.#account.isSuppressedFor(reason)
    );
  }
}
