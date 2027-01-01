import { randomUUID } from "node:crypto";

import type { SimClock } from "../../../util/clock/sim-clock.js";
import { simSesBareAddress } from "../email/sim-ses-address.js";
import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";
import type { SimSesEventPublisher } from "./sim-ses-event-publisher.js";
import type { SimSesBouncedRecipient } from "./sim-ses-sending-event.js";

const reportingMta = "smtp-out.amazonses.com";

/**
 * How a recipient's mail system turned a message away.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html#event-publishing-retrieving-sns-contents-bounce-object
 */
export type SimSesBounceType = "Permanent" | "Transient" | "Undetermined";

/**
 * One bounce, for however many recipients of a message it covers.
 */
export interface SimSesBounce {
  readonly recipients: readonly string[];
  readonly bounceType: SimSesBounceType;
  readonly bounceSubType: string;
}

/**
 * One complaint, for however many recipients of a message it covers.
 */
export interface SimSesComplaint {
  readonly recipients: readonly string[];
  readonly complaintSubType?: string | undefined;
}

interface SimSesMessageOutcomesProperties {
  readonly publisher: SimSesEventPublisher;
  readonly clock: SimClock;
}

/**
 * Publishes what became of an accepted message, one method for each event type.
 */
export class SimSesMessageOutcomes {
  readonly #publisher: SimSesEventPublisher;
  readonly #clock: SimClock;

  constructor(properties: SimSesMessageOutcomesProperties) {
    this.#publisher = properties.publisher;
    this.#clock = properties.clock;
  }

  sent(email: SimSesSentEmail): void {
    this.#publisher.publish("SEND", email, { send: {} });
  }

  rejected(email: SimSesSentEmail, reason: string): void {
    this.#publisher.publish("REJECT", email, { reject: { reason } });
  }

  /**
   * The template and its data did not go together. An inline template has no
   * name to report.
   */
  renderingFailed(email: SimSesSentEmail, errorMessage: string): void {
    const { templateName } = email;

    this.#publisher.publish("RENDERING_FAILURE", email, {
      failure: {
        errorMessage,
        ...(templateName !== undefined && { templateName }),
      },
    });
  }

  /**
   * The recipients' mail systems accepted the message, all at once.
   */
  delivered(email: SimSesSentEmail, recipients: readonly string[]): void {
    if (recipients.length === 0) {
      return;
    }

    const now = this.#clock.now();

    this.#publisher.publish("DELIVERY", email, {
      delivery: {
        timestamp: now.toISOString(),
        processingTimeMillis: now.getTime() - email.sentDate.getTime(),
        recipients: bareAddresses(recipients),
        smtpResponse: "250 2.6.0 Message received",
        reportingMTA: reportingMta,
      },
    });
  }

  bounced(email: SimSesSentEmail, bounce: SimSesBounce): void {
    const { bounceType, bounceSubType } = bounce;

    if (bounce.recipients.length === 0) {
      return;
    }

    this.#publisher.publish("BOUNCE", email, {
      bounce: {
        bounceType,
        bounceSubType,
        bouncedRecipients: bareAddresses(bounce.recipients).map(
          (emailAddress) => bouncedRecipient(emailAddress, bounce),
        ),
        timestamp: this.#clock.now().toISOString(),
        feedbackId: feedbackId(),
        reportingMTA: `dsn; ${reportingMta}`,
      },
    });
  }

  complained(email: SimSesSentEmail, complaint: SimSesComplaint): void {
    if (complaint.recipients.length === 0) {
      return;
    }

    const timestamp = this.#clock.now().toISOString();
    const isReported = complaint.complaintSubType === undefined;

    this.#publisher.publish("COMPLAINT", email, {
      complaint: {
        complainedRecipients: bareAddresses(complaint.recipients).map(
          (emailAddress) => ({ emailAddress }),
        ),
        timestamp,
        feedbackId: feedbackId(),
        complaintSubType: complaint.complaintSubType ?? null,
        ...(isReported && {
          complaintFeedbackType: "abuse",
          arrivalDate: timestamp,
        }),
      },
    });
  }
}

/**
 * What a bounce says about one recipient. A mail system sends a status and a
 * diagnostic code with a permanent bounce.
 */
function bouncedRecipient(
  emailAddress: string,
  bounce: SimSesBounce,
): SimSesBouncedRecipient {
  if (bounce.bounceType !== "Permanent") {
    return { emailAddress };
  }

  return {
    emailAddress,
    action: "failed",
    status: "5.1.1",
    diagnosticCode: diagnosticCode(bounce.bounceSubType),
  };
}

function diagnosticCode(cause: string): string {
  if (cause === "OnAccountSuppressionList" || cause === "Suppressed") {
    return (
      "Amazon SES did not send the message to this address because it is on " +
      "a suppression list."
    );
  }

  return "smtp; 550 5.1.1 user unknown";
}

function feedbackId(): string {
  return `${randomUUID()}-000000`;
}

function bareAddresses(recipients: readonly string[]): readonly string[] {
  return recipients.map((recipient) => simSesBareAddress(recipient));
}
