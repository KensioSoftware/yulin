import { simSesBareAddress } from "../../email/sim-ses-address.js";
import type { SimSesSuppressedRecipient } from "../../email/sim-ses-sent-email.js";
import type { SimSesActiveSuppression } from "../../suppression/sim-ses-active-suppression.js";
import type { SimSesSuppressionList } from "../../suppression/sim-ses-suppression-list.js";

interface SimSesSuppressionCheckProperties {
  readonly suppression: SimSesSuppressionList;
  readonly active: SimSesActiveSuppression;
}

/**
 * Finds the recipients of a message that the suppression list holds back.
 *
 * SES accepts a message to a suppressed address and does not deliver it. An
 * address is held back when it is on the list for a reason that applies to the
 * message, which its configuration set or the account decides.
 */
export class SimSesSuppressionCheck {
  readonly #suppression: SimSesSuppressionList;
  readonly #active: SimSesActiveSuppression;

  constructor(properties: SimSesSuppressionCheckProperties) {
    this.#suppression = properties.suppression;
    this.#active = properties.active;
  }

  /**
   * The recipients held back, as the request wrote them.
   */
  withheldFrom(
    recipients: readonly string[],
    configurationSetName: string | undefined,
  ): readonly SimSesSuppressedRecipient[] {
    return recipients.flatMap((recipient) => {
      const suppressed = this.#suppression.matching(
        simSesBareAddress(recipient),
      );

      if (
        suppressed === undefined ||
        !this.#active.appliesTo(configurationSetName, suppressed.reason)
      ) {
        return [];
      }

      return { emailAddress: recipient, reason: suppressed.reason };
    });
  }
}
