import type { SimClock } from "../../../util/clock/sim-clock.js";
import { simSesBareAddress } from "../email/sim-ses-address.js";
import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";
import type { SimSesSentEmailStore } from "../email/sim-ses-sent-email-store.js";
import { SimSesFeedbackError } from "../error/sim-ses.error.js";
import type {
  SimSesBounceType,
  SimSesMessageOutcomes,
} from "../event/sim-ses-message-outcomes.js";
import type { SimSesActiveSuppression } from "../suppression/sim-ses-active-suppression.js";
import { requiredSimSesSuppressionAddress } from "../suppression/sim-ses-suppression-address.js";
import type { SimSesSuppressionList } from "../suppression/sim-ses-suppression-list.js";
import {
  requiredSimSesSuppressionReason,
  type SimSesSuppressionReason,
} from "../suppression/sim-ses-suppression-reason.js";
import type { SimSesSuppressedDestination } from "../suppression/sim-ses-suppressed-destination.js";

/** A bounce or complaint reported for one recipient of an accepted message. */
export interface SimSesFeedback {
  readonly messageId: string;
  readonly emailAddress: string;
  readonly reason: SimSesSuppressionReason;

  /**
   * What kind of bounce it is, which is `Permanent` unless this says otherwise.
   *
   * A permanent bounce is the only kind that suppresses the address.
   */
  readonly bounceType?: SimSesBounceType | undefined;

  /** The subtype of the bounce, such as `MailboxFull`. The default is `General`. */
  readonly bounceSubType?: string | undefined;
}

interface SimSesFeedbackRecorderProperties {
  readonly sent: SimSesSentEmailStore;
  readonly active: SimSesActiveSuppression;
  readonly suppression: SimSesSuppressionList;
  readonly outcomes: SimSesMessageOutcomes;
  readonly clock: SimClock;
}

/**
 * Applies delivery feedback to the account suppression list, and publishes it
 * to the event destinations of the message it is about.
 */
export class SimSesFeedbackRecorder {
  readonly #sent: SimSesSentEmailStore;
  readonly #active: SimSesActiveSuppression;
  readonly #suppression: SimSesSuppressionList;
  readonly #outcomes: SimSesMessageOutcomes;
  readonly #clock: SimClock;

  constructor(properties: SimSesFeedbackRecorderProperties) {
    this.#sent = properties.sent;
    this.#active = properties.active;
    this.#suppression = properties.suppression;
    this.#outcomes = properties.outcomes;
    this.#clock = properties.clock;
  }

  /**
   * Record a bounce or complaint for one recipient of an accepted message.
   *
   * The returned entry is undefined where the feedback suppresses nothing. That
   * is a bounce that is not permanent, or a reason that is not suppressed for
   * on this send.
   */
  record(feedback: SimSesFeedback): SimSesSuppressedDestination | undefined {
    const email = this.#sent.require(feedback.messageId);
    const emailAddress = requiredSimSesSuppressionAddress(
      feedback.emailAddress,
    );
    const reason = requiredSimSesSuppressionReason(feedback.reason);
    const recipient = requiredRecipient(email, emailAddress);
    const bounceType = feedback.bounceType ?? "Permanent";

    if (reason === "BOUNCE") {
      this.#outcomes.bounced(email, {
        recipients: [recipient],
        bounceType,
        bounceSubType: feedback.bounceSubType ?? "General",
      });
    } else {
      this.#outcomes.complained(email, { recipients: [recipient] });
    }

    const suppresses = reason === "COMPLAINT" || bounceType === "Permanent";

    if (
      !suppresses ||
      !this.#active.appliesTo(email.configurationSetName, reason)
    ) {
      return undefined;
    }

    return this.#suppression.put(recipient, reason, this.#clock.now());
  }
}

function requiredRecipient(
  email: SimSesSentEmail,
  emailAddress: string,
): string {
  const wanted = emailAddress.toLowerCase();
  const recipient = email.recipients
    .map((address) => simSesBareAddress(address))
    .find((address) => address.toLowerCase() === wanted);

  if (recipient === undefined) {
    throw new SimSesFeedbackError(
      `${emailAddress} is not a recipient of sim SES message ${email.messageId}.`,
    );
  }

  return recipient;
}
