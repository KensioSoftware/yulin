import {
  requiredSimSesFromAddress,
  simSesBareAddress,
} from "../../email/sim-ses-address.js";
import type { SimSesMessageTag } from "../../email/sim-ses-message-parts.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import { simSesCallerIdentity } from "../../event/sim-ses-event-tags.js";
import type { SimSesSendAuthorizer } from "../authorize/sim-ses-send-authorizer.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimSendBulkEmailCommand,
  SimSendBulkEmailCommandInput,
  SimSendBulkEmailCommandOutput,
  SimSesBulkEmailEntry,
  SimSesBulkEmailEntryResult,
} from "./bulk-send.command.js";
import type {
  SimSesMessageHeaderInput,
  SimSesTemplate,
} from "./send.command.js";
import { simSesBulkFailure } from "./sim-ses-bulk-status.js";
import type { SimSesContentReader } from "./sim-ses-content.js";
import {
  readSimSesDestination,
  simSesRecipients,
} from "./sim-ses-destination.js";
import type { SimSesMessageAcceptance } from "./sim-ses-message-acceptance.js";
import { readSimSesMessageTags } from "./sim-ses-message-tags.js";
import type { SimSesOutgoingMessage } from "./sim-ses-outbox.js";
import type { SimSesSendingCheck } from "./sim-ses-sending-check.js";
import { refuseUnsimulatedSendInput } from "./sim-ses-unsimulated-send-input.js";

/** How many entries, and so how many messages, one request can hold. */
const maximumEntries = 50;

interface SimSesSendBulkEmailProperties {
  readonly content: SimSesContentReader;
  readonly sendingCheck: SimSesSendingCheck;
  readonly acceptance: SimSesMessageAcceptance;
  readonly authorizer: SimSesSendAuthorizer;
}

/** What every message of the request has in common. */
type SimSesBulkEnvelope = Omit<
  SimSesOutgoingMessage,
  "content" | "destination" | "emailTags"
>;

/**
 * The SendBulkEmail command, which sends one template to many destinations.
 *
 * Each entry is a message of its own, and is accepted or refused on its own.
 * The request succeeds either way, and the result of each entry says which.
 *
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendBulkEmail.html
 */
export class SimSesSendBulkEmail {
  readonly #content: SimSesContentReader;
  readonly #sendingCheck: SimSesSendingCheck;
  readonly #acceptance: SimSesMessageAcceptance;
  readonly #authorizer: SimSesSendAuthorizer;

  constructor(properties: SimSesSendBulkEmailProperties) {
    this.#content = properties.content;
    this.#sendingCheck = properties.sendingCheck;
    this.#acceptance = properties.acceptance;
    this.#authorizer = properties.authorizer;
  }

  /**
   * Send every entry, and report on each in the order they came.
   */
  handle(
    command: SimSendBulkEmailCommand,
    options?: SimSesRequestOptions,
  ): SimSendBulkEmailCommandOutput {
    const { input } = command;

    refuseUnsimulatedSendInput("SendBulkEmail", input);

    const entries = requiredEntries(input);
    const template = requiredTemplate(input);
    const envelope = this.envelope(input, options, entries, template);
    const defaultTags = readSimSesMessageTags(input.DefaultEmailTags);

    // Every entry is rendered before any is sent. A request this simulator
    // refuses as a whole has then sent nothing.
    const prepared = entries.map((entry) =>
      this.prepared(() => ({
        ...envelope,
        destination: readSimSesDestination(entry.Destination),
        emailTags: replacedTags(
          defaultTags,
          readSimSesMessageTags(entry.ReplacementTags),
        ),
        content: this.#content.read({
          Template: entryTemplate(template, entry),
        }),
      })),
    );

    return {
      $metadata: {},
      BulkEmailEntryResults: prepared.map((entry) =>
        "content" in entry ? this.sent(entry) : entry,
      ),
    };
  }

  private envelope(
    input: SimSendBulkEmailCommandInput,
    options: SimSesRequestOptions | undefined,
    entries: readonly SimSesBulkEmailEntry[],
    template: SimSesTemplate,
  ): SimSesBulkEnvelope {
    const fromEmailAddress = requiredSimSesFromAddress(input.FromEmailAddress);
    const feedbackAddress = input.FeedbackForwardingEmailAddress;
    const configurationSetName = this.#sendingCheck.applying({
      fromEmailAddress,
      configurationSetName: input.ConfigurationSetName,
    });
    const feedbackForwardingEmailAddress =
      feedbackAddress === undefined
        ? undefined
        : simSesBareAddress(feedbackAddress);
    const caller = this.#authorizer.authorize(
      {
        action: "ses:SendBulkTemplatedEmail",
        fromEmailAddress,
        recipients: entries.flatMap((entry) =>
          simSesRecipients(readSimSesDestination(entry.Destination)),
        ),
        configurationSetName,
        templateName: template.TemplateName,
        feedbackForwardingEmailAddress,
      },
      options?.caller,
    );

    return {
      fromEmailAddress,
      replyToAddresses: [...(input.ReplyToAddresses ?? [])],
      configurationSetName,
      callerIdentity: simSesCallerIdentity(caller),
      feedbackForwardingEmailAddress,
    };
  }

  /**
   * Read the message of one entry, or the result it reports where that fails.
   */
  private prepared(
    read: () => SimSesOutgoingMessage,
  ): SimSesOutgoingMessage | SimSesBulkEmailEntryResult {
    try {
      return read();
    } catch (error) {
      return simSesBulkFailure(error);
    }
  }

  private sent(message: SimSesOutgoingMessage): SimSesBulkEmailEntryResult {
    try {
      return {
        Status: "SUCCESS",
        MessageId: this.#acceptance.accept(message),
      };
    } catch (error) {
      return simSesBulkFailure(error);
    }
  }
}

function requiredEntries(
  input: SimSendBulkEmailCommandInput,
): readonly SimSesBulkEmailEntry[] {
  const entries = input.BulkEmailEntries ?? [];

  if (entries.length === 0 || entries.length > maximumEntries) {
    throw new SimSesBadRequestException(
      `1 validation error detected: Value at 'bulkEmailEntries' failed to ` +
        `satisfy constraint: Member must have between 1 and ` +
        `${String(maximumEntries)} entries`,
    );
  }

  return entries;
}

function requiredTemplate(input: SimSendBulkEmailCommandInput): SimSesTemplate {
  const template = input.DefaultContent?.Template;

  if (template === undefined) {
    throw new SimSesBadRequestException(
      "1 validation error detected: Value at 'defaultContent.template' " +
        "failed to satisfy constraint: Member must not be null",
    );
  }

  return template;
}

/**
 * The template as one entry fills it in.
 *
 * An entry's data takes the place of the default data as a whole. An entry with
 * none, or with an empty object, is rendered from the default data.
 */
function entryTemplate(
  template: SimSesTemplate,
  entry: SimSesBulkEmailEntry,
): SimSesTemplate {
  const replacement =
    entry.ReplacementEmailContent?.ReplacementTemplate?.ReplacementTemplateData;
  const isReplaced =
    replacement !== undefined &&
    !["", "{}"].includes(replacement.replaceAll(/\s/gu, ""));

  return {
    ...template,
    TemplateData: isReplaced ? replacement : template.TemplateData,
    Headers: replacedHeaders(
      template.Headers ?? [],
      entry.ReplacementHeaders ?? [],
    ),
  };
}

function replacedHeaders(
  defaults: readonly SimSesMessageHeaderInput[],
  replacements: readonly SimSesMessageHeaderInput[],
): readonly SimSesMessageHeaderInput[] {
  const replaced = new Set(
    replacements.map((header) => header.Name?.toLowerCase()),
  );

  return [
    ...defaults.filter((header) => !replaced.has(header.Name?.toLowerCase())),
    ...replacements,
  ];
}

function replacedTags(
  defaults: readonly SimSesMessageTag[],
  replacements: readonly SimSesMessageTag[],
): readonly SimSesMessageTag[] {
  const replaced = new Set(replacements.map((tag) => tag.name));

  return [
    ...defaults.filter((tag) => !replaced.has(tag.name)),
    ...replacements,
  ];
}
