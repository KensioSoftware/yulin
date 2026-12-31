import type { SimSesAccount } from "../../account/sim-ses-account.js";
import type { SimSesConfigurationSetStore } from "../../configuration-set/sim-ses-configuration-set-store.js";
import { simSesBareAddress } from "../../email/sim-ses-address.js";
import {
  SimSesAccountSendingPausedException,
  SimSesMissingConfigurationSetException,
  SimSesSendingPausedException,
  type SimSesError,
} from "../../error/sim-ses.error.js";
import type { SimSesIdentityStore } from "../../identity/sim-ses-identity-store.js";

interface SimSesSendingCheckProperties {
  readonly account: SimSesAccount;
  readonly identities: SimSesIdentityStore;
  readonly configurationSets: SimSesConfigurationSetStore;
}

interface SimSesConfiguredSend {
  readonly fromEmailAddress: string;
  readonly configurationSetName: string | undefined;
}

/**
 * Which configuration set a send goes through, and whether the account and the
 * set are sending at all.
 */
export class SimSesSendingCheck {
  readonly #account: SimSesAccount;
  readonly #identities: SimSesIdentityStore;
  readonly #configurationSets: SimSesConfigurationSetStore;

  constructor(properties: SimSesSendingCheckProperties) {
    this.#account = properties.account;
    this.#identities = properties.identities;
    this.#configurationSets = properties.configurationSets;
  }

  /**
   * The set this send is made through, or nothing where neither the send nor
   * the identity names one.
   *
   * A verified identity gives its default set to a send that names none. An
   * address verified on its own answers for itself, and the domain it is at
   * does not.
   *
   * https://docs.aws.amazon.com/ses/latest/dg/managing-configuration-sets.html#default-config-sets
   */
  applying(send: SimSesConfiguredSend): string | undefined {
    if (send.configurationSetName !== undefined) {
      return send.configurationSetName;
    }

    return this.#identities.verifying(simSesBareAddress(send.fromEmailAddress))
      ?.settings.configurationSetName;
  }

  /**
   * Refuse a send through a set that is not there, or while sending is off for
   * the set or the account.
   */
  check(configurationSetName: string | undefined): void {
    const problem = this.problem(configurationSetName);

    if (problem !== undefined) {
      throw problem;
    }
  }

  /**
   * Why a send cannot be made, or nothing where it can. Another simulated
   * service reports this itself, and does not throw it.
   */
  problem(configurationSetName: string | undefined): SimSesError | undefined {
    if (!this.#account.sendingEnabled) {
      return new SimSesAccountSendingPausedException();
    }

    if (configurationSetName === undefined) {
      return undefined;
    }

    const configurationSet = this.#configurationSets.find(configurationSetName);

    if (configurationSet === undefined) {
      return new SimSesMissingConfigurationSetException(configurationSetName);
    }

    if (!configurationSet.sendingEnabled) {
      return new SimSesSendingPausedException(
        `Email sending is disabled for configuration set ` +
          `${configurationSetName}.`,
      );
    }

    return undefined;
  }
}
