import type { SimSesOutbox } from "./sim-ses-outbox.js";
import type { SimSesSendingCheck } from "./sim-ses-sending-check.js";
import type { SimSesVerifiedIdentityCheck } from "./sim-ses-verified-identities.js";

/**
 * A message another simulated service is sending through SES on an account's
 * behalf.
 *
 * One recipient, and a plain text body. That is the whole of what a service
 * sender needs so far: a Cognito user pool writes one message to one user at a
 * time, and writes it as text.
 */
export interface SimSesServiceSendRequest {
  readonly fromEmailAddress: string;
  readonly toAddress: string;
  readonly replyToAddresses: readonly string[];
  readonly subject: string;
  readonly body: string;
  readonly configurationSetName: string | undefined;
}

/**
 * What SES made of the message: the id it would have answered with, or why it
 * would have turned the message down.
 *
 * A refusal comes back rather than being thrown. The service that asked
 * reports it in its own vocabulary, and an SES exception crossing the boundary
 * would leave that service repackaging one error as another.
 */
export interface SimSesServiceSendResult {
  readonly messageId?: string | undefined;
  readonly refusedBecause?: string | undefined;
}

interface SimSesServiceSendProperties {
  readonly identityCheck: SimSesVerifiedIdentityCheck;
  readonly sendingCheck: SimSesSendingCheck;
  readonly outbox: SimSesOutbox;
}

/**
 * A send that reaches SES from another simulated service rather than from a
 * caller with an SDK client.
 *
 * The identity check and the recorded message are the same as `SendEmail`.
 * IAM is the difference, and it is left out on purpose: a Cognito user pool
 * with `EmailSendingAccount: DEVELOPER` sends as the Cognito service through a
 * service-linked role, so the permissions of whoever called `SignUp` decide
 * nothing about it. Simulated Lambda triggers skip the `Invoke` command for
 * the same reason.
 *
 * The sandbox still applies. That is the point of routing a pool's messages
 * through here rather than recording them and calling it a send. An account
 * configured for SES and still in the sandbox is the way this fails in a
 * deployment.
 *
 * The suppression list applies too, and refuses nothing. A pool's message to a
 * suppressed recipient is accepted and recorded as held back, exactly as one
 * an SDK caller sent would be.
 *
 * The configuration set applies as it does to any other send. A pool that
 * names none sends through the set its identity carries, and a set with
 * sending switched off turns the message down.
 */
export class SimSesServiceSend {
  readonly #identityCheck: SimSesVerifiedIdentityCheck;
  readonly #sendingCheck: SimSesSendingCheck;
  readonly #outbox: SimSesOutbox;

  constructor(properties: SimSesServiceSendProperties) {
    this.#identityCheck = properties.identityCheck;
    this.#sendingCheck = properties.sendingCheck;
    this.#outbox = properties.outbox;
  }

  /**
   * Accept the message, or say why SES would have refused it.
   */
  send(request: SimSesServiceSendRequest): SimSesServiceSendResult {
    const { fromEmailAddress, toAddress } = request;
    const configurationSetName = this.#sendingCheck.applying(request);
    const refusedBecause =
      this.#identityCheck.refusal({
        fromEmailAddress,
        recipients: [toAddress],
      }) ?? this.#sendingCheck.problem(configurationSetName)?.message;

    if (refusedBecause !== undefined) {
      return { refusedBecause };
    }

    const messageId = this.#outbox.send({
      fromEmailAddress,
      destination: {
        toAddresses: [toAddress],
        ccAddresses: [],
        bccAddresses: [],
      },
      replyToAddresses: [...request.replyToAddresses],
      content: {
        subject: request.subject,
        body: { text: request.body, html: undefined },
        attachments: [],
        headers: [],
        templateName: undefined,
        templateData: undefined,
      },
      configurationSetName,
      emailTags: [],
      callerIdentity: undefined,
      feedbackForwardingEmailAddress: undefined,
    });

    return { messageId };
  }
}
