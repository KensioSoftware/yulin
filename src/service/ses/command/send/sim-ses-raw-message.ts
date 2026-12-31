import type { SimSesMessageTag } from "../../email/sim-ses-message-parts.js";
import type {
  SimSesSentEmailAttachment,
  SimSesSentEmailDestination,
} from "../../email/sim-ses-sent-email.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import { simSesMimeAddresses } from "../../mime/sim-ses-mime-addresses.js";
import { SimSesMimePart } from "../../mime/sim-ses-mime-part.js";
import type { SimSesRawMessage } from "./send.command.js";
import { requiredSimSesMessageTag } from "./sim-ses-message-tags.js";
import type { SimSesReadContent } from "./sim-ses-read-content.js";
import { refuseRepeatedSimSesHeaders } from "./sim-ses-single-headers.js";

const configurationSetHeader = "x-ses-configuration-set";
const messageTagsHeader = "x-ses-message-tags";

/**
 * The headers a recorded message reports as properties of their own, along with
 * the ones SES replaces or takes off.
 */
const reportedElsewhere = new Set([
  "bcc",
  "cc",
  "content-transfer-encoding",
  "content-type",
  "date",
  "from",
  "message-id",
  "mime-version",
  "reply-to",
  "return-path",
  "subject",
  "to",
  configurationSetHeader,
  messageTagsHeader,
]);

/**
 * A message sent as MIME, which says for itself who it is from and to.
 *
 * SES uses what the headers say wherever the request leaves it out.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/send-email-raw.html
 */
export class SimSesRawMessageReader {
  readonly #data: Uint8Array;
  readonly #message: SimSesMimePart;

  constructor(raw: SimSesRawMessage) {
    if (raw.Data === undefined || raw.Data.length === 0) {
      throw new SimSesBadRequestException(
        "1 validation error detected: Value at 'content.raw.data' failed to " +
          "satisfy constraint: Member must not be null",
      );
    }

    this.#data = Uint8Array.from(Buffer.from(raw.Data));
    this.#message = new SimSesMimePart(
      Buffer.from(this.#data).toString("latin1"),
    );

    if (!this.#message.hasBody) {
      throw new SimSesBadRequestException(
        "A raw message needs a blank line between its headers and its body.",
      );
    }

    refuseRepeatedSimSesHeaders(this.#message.headers.all);
  }

  get fromEmailAddress(): string | undefined {
    return this.#message.headers.find("From");
  }

  get destination(): SimSesSentEmailDestination {
    return {
      toAddresses: this.#message.headers.addresses("To"),
      ccAddresses: this.#message.headers.addresses("Cc"),
      bccAddresses: this.#message.headers.addresses("Bcc"),
    };
  }

  get replyToAddresses(): readonly string[] {
    return this.#message.headers.addresses("Reply-To");
  }

  get returnPath(): string | undefined {
    return this.#message.headers.find("Return-Path");
  }

  get configurationSetName(): string | undefined {
    return this.#message.headers.find(configurationSetHeader);
  }

  /**
   * The tags of the `X-SES-MESSAGE-TAGS` header, written as `a=b, c=d`.
   */
  get emailTags(): readonly SimSesMessageTag[] {
    return simSesMimeAddresses(
      this.#message.headers.find(messageTagsHeader),
    ).map((tag) => {
      const [name = "", ...value] = tag.split("=");

      return requiredSimSesMessageTag(name.trim(), value.join("=").trim());
    });
  }

  get content(): SimSesReadContent {
    const { headers, leaves } = this.#message;
    const text = leaves.find((part) => part.isBody("text/plain"));
    const html = leaves.find((part) => part.isBody("text/html"));

    return {
      subject: headers.find("Subject") ?? "",
      body: { text: text?.text, html: html?.text },
      attachments: leaves
        .filter((part) => part !== text && part !== html)
        .map((part) => attachment(part)),
      headers: headers.all.filter(
        (header) => !reportedElsewhere.has(header.name.toLowerCase()),
      ),
      templateName: undefined,
      templateData: undefined,
      rawMessage: this.#data,
    };
  }
}

/** The transfer encodings an attachment reports by the names SES gives them. */
const transferEncodings: ReadonlyMap<
  string,
  SimSesSentEmailAttachment["contentTransferEncoding"]
> = new Map([
  ["base64", "BASE64"],
  ["quoted-printable", "QUOTED_PRINTABLE"],
  ["7bit", "SEVEN_BIT"],
]);

function attachment(part: SimSesMimePart): SimSesSentEmailAttachment {
  const { headers } = part;

  return {
    rawContent: part.bytes,
    fileName: part.fileName ?? "",
    contentType: part.contentType,
    contentDisposition: part.disposition === "inline" ? "INLINE" : "ATTACHMENT",
    contentDescription: headers.find("Content-Description"),
    contentId: headers.find("Content-ID")?.replaceAll(/^<|>$/gu, ""),
    contentTransferEncoding: transferEncodings.get(
      headers.find("Content-Transfer-Encoding")?.toLowerCase() ?? "7bit",
    ),
  };
}
