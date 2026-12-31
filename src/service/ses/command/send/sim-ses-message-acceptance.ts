import type { SimSesOutbox, SimSesOutgoingMessage } from "./sim-ses-outbox.js";
import { requiredSimSesRecipients } from "./sim-ses-destination.js";
import type { SimSesSendingCheck } from "./sim-ses-sending-check.js";
import type { SimSesVerifiedIdentityCheck } from "./sim-ses-verified-identities.js";

interface SimSesMessageAcceptanceProperties {
  readonly identityCheck: SimSesVerifiedIdentityCheck;
  readonly sendingCheck: SimSesSendingCheck;
  readonly outbox: SimSesOutbox;
}

/**
 * Accepts one message for sending, or refuses it the way SES would.
 *
 * The order follows real SES. The identities are checked first and whether
 * sending is on comes second. The suppression list refuses nothing. SES accepts
 * a message to a suppressed recipient and holds it back from them, and the
 * outbox records that.
 */
export class SimSesMessageAcceptance {
  readonly #identityCheck: SimSesVerifiedIdentityCheck;
  readonly #sendingCheck: SimSesSendingCheck;
  readonly #outbox: SimSesOutbox;

  constructor(properties: SimSesMessageAcceptanceProperties) {
    this.#identityCheck = properties.identityCheck;
    this.#sendingCheck = properties.sendingCheck;
    this.#outbox = properties.outbox;
  }

  /**
   * Take a message on, and answer with its id.
   */
  accept(message: SimSesOutgoingMessage): string {
    this.#identityCheck.check({
      fromEmailAddress: message.fromEmailAddress,
      recipients: requiredSimSesRecipients(message.destination),
    });
    this.#sendingCheck.check(message.configurationSetName);

    return this.#outbox.send(message);
  }
}
