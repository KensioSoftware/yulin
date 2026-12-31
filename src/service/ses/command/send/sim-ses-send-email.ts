import {
  requiredSimSesFromAddress,
  simSesBareAddress,
} from "../../email/sim-ses-address.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import { simSesCallerIdentity } from "../../event/sim-ses-event-tags.js";
import type {
  SimSesSendAction,
  SimSesSendAuthorizer,
} from "../authorize/sim-ses-send-authorizer.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimSendEmailCommand,
  SimSendEmailCommandInput,
  SimSendEmailCommandOutput,
  SimSesEmailContent,
} from "./send.command.js";
import type { SimSesContentReader } from "./sim-ses-content.js";
import {
  readSimSesDestination,
  requiredSimSesRecipients,
} from "./sim-ses-destination.js";
import type { SimSesMessageAcceptance } from "./sim-ses-message-acceptance.js";
import { readSimSesMessageTags } from "./sim-ses-message-tags.js";
import type { SimSesOutgoingMessage } from "./sim-ses-outbox.js";
import { SimSesRawMessageReader } from "./sim-ses-raw-message.js";
import type { SimSesSendingCheck } from "./sim-ses-sending-check.js";
import { refuseUnsimulatedSendInput } from "./sim-ses-unsimulated-send-input.js";

interface SimSesSendEmailProperties {
  readonly content: SimSesContentReader;
  readonly sendingCheck: SimSesSendingCheck;
  readonly acceptance: SimSesMessageAcceptance;
  readonly authorizer: SimSesSendAuthorizer;
}

/** Everything about a message but what it says and who sent it. */
type SimSesEnvelope = Omit<SimSesOutgoingMessage, "callerIdentity" | "content">;

/**
 * The SendEmail command.
 *
 * The message goes to the outbox, where a test can read it. IAM decides the
 * request before the service looks at it, as it does on real SES. A caller with
 * no permission is refused whether or not its identities are verified.
 */
export class SimSesSendEmail {
  readonly #content: SimSesContentReader;
  readonly #sendingCheck: SimSesSendingCheck;
  readonly #acceptance: SimSesMessageAcceptance;
  readonly #authorizer: SimSesSendAuthorizer;

  constructor(properties: SimSesSendEmailProperties) {
    this.#content = properties.content;
    this.#sendingCheck = properties.sendingCheck;
    this.#acceptance = properties.acceptance;
    this.#authorizer = properties.authorizer;
  }

  /**
   * Accept a message, or refuse it the way SES would.
   */
  handle(
    command: SimSendEmailCommand,
    options?: SimSesRequestOptions,
  ): SimSendEmailCommandOutput {
    const { input } = command;

    refuseUnsimulatedSendInput("SendEmail", input);

    const raw = rawMessage(input.Content);
    const envelope = this.envelope(input, raw);
    const caller = this.#authorizer.authorize(
      {
        action: sendAction(input.Content),
        fromEmailAddress: envelope.fromEmailAddress,
        recipients: requiredSimSesRecipients(envelope.destination),
        configurationSetName: envelope.configurationSetName,
        templateName: input.Content?.Template?.TemplateName,
        feedbackForwardingEmailAddress: envelope.feedbackForwardingEmailAddress,
      },
      options?.caller,
    );

    refuseMixedContent(input.Content);

    const messageId = this.#acceptance.accept({
      ...envelope,
      callerIdentity: simSesCallerIdentity(caller),
      content: raw?.content ?? this.#content.read(input.Content),
    });

    return { $metadata: {}, MessageId: messageId };
  }

  /**
   * Who the message is from and to, and how it is sent.
   *
   * A MIME message says these in its headers. What the request says wins.
   */
  private envelope(
    input: SimSendEmailCommandInput,
    raw: SimSesRawMessageReader | undefined,
  ): SimSesEnvelope {
    const fromEmailAddress = requiredSimSesFromAddress(
      input.FromEmailAddress ?? raw?.fromEmailAddress,
    );
    const feedbackAddress =
      input.FeedbackForwardingEmailAddress ?? raw?.returnPath;

    return {
      fromEmailAddress,
      destination:
        raw !== undefined && input.Destination === undefined
          ? raw.destination
          : readSimSesDestination(input.Destination),
      replyToAddresses: [
        ...(input.ReplyToAddresses ?? raw?.replyToAddresses ?? []),
      ],
      configurationSetName: this.#sendingCheck.applying({
        fromEmailAddress,
        configurationSetName:
          input.ConfigurationSetName ?? raw?.configurationSetName,
      }),
      emailTags:
        raw !== undefined && input.EmailTags === undefined
          ? raw.emailTags
          : readSimSesMessageTags(input.EmailTags),
      feedbackForwardingEmailAddress:
        feedbackAddress === undefined
          ? undefined
          : simSesBareAddress(feedbackAddress),
    };
  }
}

/**
 * Refuse content of more than one kind.
 */
function refuseMixedContent(content: SimSesEmailContent | undefined): void {
  const kinds = [content?.Simple, content?.Raw, content?.Template];

  if (kinds.filter((kind) => kind !== undefined).length > 1) {
    throw new SimSesBadRequestException(
      "Content must specify only one of Simple, Raw or Template.",
    );
  }
}

function rawMessage(
  content: SimSesEmailContent | undefined,
): SimSesRawMessageReader | undefined {
  return content?.Raw === undefined
    ? undefined
    : new SimSesRawMessageReader(content.Raw);
}

function sendAction(content: SimSesEmailContent | undefined): SimSesSendAction {
  if (content?.Raw !== undefined) {
    return "ses:SendRawEmail";
  }

  return content?.Template === undefined
    ? "ses:SendEmail"
    : "ses:SendTemplatedEmail";
}
