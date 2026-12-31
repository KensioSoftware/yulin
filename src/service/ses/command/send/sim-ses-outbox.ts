import { randomUUID } from "node:crypto";

import type { SimClock } from "../../../../util/clock/sim-clock.js";
import {
  type SimSesMailboxScenario,
  simSesMailboxScenario,
} from "../../email/sim-ses-mailbox-simulator.js";
import type { SimSesMessageTag } from "../../email/sim-ses-message-parts.js";
import type { SimSesRenderingFailures } from "../../email/sim-ses-rendering-failures.js";
import type { SimSesSentEmailStore } from "../../email/sim-ses-sent-email-store.js";
import {
  SimSesSentEmail,
  type SimSesSentEmailDestination,
} from "../../email/sim-ses-sent-email.js";
import type { SimSesMessageOutcomes } from "../../event/sim-ses-message-outcomes.js";
import { carriesSimSesTestVirus } from "../../event/sim-ses-virus-scan.js";
import type { SimSesReadContent } from "./sim-ses-read-content.js";
import type { SimSesSuppressionCheck } from "./sim-ses-suppression-check.js";

/**
 * One message that has passed every check a send makes.
 */
export interface SimSesOutgoingMessage {
  readonly fromEmailAddress: string;
  readonly destination: SimSesSentEmailDestination;
  readonly replyToAddresses: readonly string[];
  readonly content: SimSesReadContent;
  readonly configurationSetName: string | undefined;
  readonly emailTags: readonly SimSesMessageTag[];
  readonly callerIdentity: string | undefined;
  readonly feedbackForwardingEmailAddress: string | undefined;
}

interface SimSesOutboxProperties {
  readonly sent: SimSesSentEmailStore;
  readonly renderingFailures: SimSesRenderingFailures;
  readonly suppressionCheck: SimSesSuppressionCheck;
  readonly outcomes: SimSesMessageOutcomes;
  readonly clock: SimClock;
}

/**
 * Takes a message SES has accepted, keeps it, and publishes what becomes of it.
 *
 * Every way of sending ends here. An ordinary recipient takes delivery straight
 * away. One on the suppression list, and one at the SES mailbox simulator, gets
 * the outcome real SES reports for it.
 *
 * A message whose template did not render still gets an id, as SES answers
 * before it renders. It is kept apart from the messages that went out.
 */
export class SimSesOutbox {
  readonly #sent: SimSesSentEmailStore;
  readonly #renderingFailures: SimSesRenderingFailures;
  readonly #suppressionCheck: SimSesSuppressionCheck;
  readonly #outcomes: SimSesMessageOutcomes;
  readonly #clock: SimClock;

  constructor(properties: SimSesOutboxProperties) {
    this.#sent = properties.sent;
    this.#renderingFailures = properties.renderingFailures;
    this.#suppressionCheck = properties.suppressionCheck;
    this.#outcomes = properties.outcomes;
    this.#clock = properties.clock;
  }

  /**
   * Send one message, and answer with the id SES gives it.
   */
  send(message: SimSesOutgoingMessage): string {
    const { content, destination, configurationSetName } = message;
    const email = new SimSesSentEmail({
      ...message,
      ...content,
      messageId: randomUUID(),
      suppressedRecipients: this.#suppressionCheck.withheldFrom(
        [
          ...destination.toAddresses,
          ...destination.ccAddresses,
          ...destination.bccAddresses,
        ],
        configurationSetName,
      ),
      sentDate: this.#clock.now(),
    });

    if (content.renderingFailure !== undefined) {
      this.failedToRender(email, content.renderingFailure);

      return email.messageId;
    }

    this.#sent.add(email);
    this.#outcomes.sent(email);

    if (carriesSimSesTestVirus(email)) {
      this.#outcomes.rejected(email, "Bad content");
    } else {
      this.publishSuppressed(email);
      this.publishReceived(email);
    }

    return email.messageId;
  }

  /**
   * Keep and report a message SES accepted and then could not render.
   */
  private failedToRender(email: SimSesSentEmail, errorMessage: string): void {
    this.#renderingFailures.record({
      messageId: email.messageId,
      fromEmailAddress: email.fromEmailAddress,
      destination: email.destination,
      templateName: email.templateName,
      templateData: email.templateData,
      configurationSetName: email.configurationSetName,
      errorMessage,
      failedDate: email.sentDate,
    });
    this.#outcomes.sent(email);
    this.#outcomes.renderingFailed(email, errorMessage);
  }

  /**
   * What SES reports for the recipients it held the message back from.
   */
  private publishSuppressed(email: SimSesSentEmail): void {
    const onList = "OnAccountSuppressionList";
    const listedFor = (reason: string): readonly string[] =>
      email.suppressedRecipients
        .filter((recipient) => recipient.reason === reason)
        .map((recipient) => recipient.emailAddress);

    this.#outcomes.bounced(email, {
      recipients: listedFor("BOUNCE"),
      bounceType: "Permanent",
      bounceSubType: onList,
    });
    this.#outcomes.complained(email, {
      recipients: listedFor("COMPLAINT"),
      complaintSubType: onList,
    });
  }

  /**
   * What becomes of the message at the recipients it was handed on to.
   */
  private publishReceived(email: SimSesSentEmail): void {
    const received = Map.groupBy(handedOn(email), simSesMailboxScenario);
    const at = (scenario: SimSesMailboxScenario): readonly string[] =>
      received.get(scenario) ?? [];

    this.#outcomes.delivered(email, [
      ...at("success"),
      ...at("ooto"),
      ...at("complaint"),
    ]);
    this.#outcomes.bounced(email, {
      recipients: at("bounce"),
      bounceType: "Permanent",
      bounceSubType: "General",
    });
    this.#outcomes.bounced(email, {
      recipients: at("suppressionlist"),
      bounceType: "Permanent",
      bounceSubType: "Suppressed",
    });
    this.#outcomes.bounced(email, {
      recipients: at("ooto"),
      bounceType: "Transient",
      bounceSubType: "AutoReply",
    });
    this.#outcomes.complained(email, { recipients: at("complaint") });
  }
}

function handedOn(email: SimSesSentEmail): readonly string[] {
  const withheld = new Set(
    email.suppressedRecipients.map((recipient) => recipient.emailAddress),
  );

  return email.recipients.filter((recipient) => !withheld.has(recipient));
}
