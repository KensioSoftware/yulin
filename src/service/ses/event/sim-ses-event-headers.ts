import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";
import { SimSesMimePart } from "../mime/sim-ses-mime-part.js";
import type {
  SimSesEventCommonHeaders,
  SimSesEventHeader,
} from "./sim-ses-sending-event.js";

/**
 * The headers of a message, as an event record lists them.
 *
 * Blind copied recipients are left out, as they are of the message itself. A
 * subject is left out where the event is published before SES has rendered it.
 */
export function simSesEventHeaders(
  email: SimSesSentEmail,
  subject: string | undefined,
): readonly SimSesEventHeader[] {
  return [
    { name: "From", value: email.fromEmailAddress },
    ...addressHeader("Reply-To", email.replyToAddresses),
    ...addressHeader("To", email.destination.toAddresses),
    ...addressHeader("Cc", email.destination.ccAddresses),
    ...subjectHeader(subject),
    { name: "MIME-Version", value: "1.0" },
    { name: "Content-Type", value: contentType(email) },
    ...email.headers,
  ];
}

/**
 * The commonly used headers of a message, under their own names.
 */
export function simSesEventCommonHeaders(
  email: SimSesSentEmail,
  subject: string | undefined,
): SimSesEventCommonHeaders {
  const { replyToAddresses, destination } = email;

  return {
    from: [email.fromEmailAddress],
    ...(replyToAddresses.length > 0 && { replyTo: replyToAddresses }),
    to: destination.toAddresses,
    ...(destination.ccAddresses.length > 0 && { cc: destination.ccAddresses }),
    messageId: email.messageId,
    ...(subject !== undefined && { subject }),
  };
}

function addressHeader(
  name: string,
  addresses: readonly string[],
): readonly SimSesEventHeader[] {
  return addresses.length === 0 ? [] : [{ name, value: addresses.join(", ") }];
}

function subjectHeader(
  subject: string | undefined,
): readonly SimSesEventHeader[] {
  return subject === undefined ? [] : [{ name: "Subject", value: subject }];
}

/**
 * The content type the message was sent with, or the one SES would give the
 * message it builds from these parts.
 */
function contentType(email: SimSesSentEmail): string {
  if (email.rawMessage !== undefined) {
    const { headers } = new SimSesMimePart(
      Buffer.from(email.rawMessage).toString("latin1"),
    );

    return headers.find("Content-Type") ?? "text/plain; charset=UTF-8";
  }

  const boundary = `boundary="----=_Part_${email.messageId}"`;

  if (email.attachments.length > 0) {
    return `multipart/mixed; ${boundary}`;
  }

  if (email.body.html === undefined) {
    return "text/plain; charset=UTF-8";
  }

  return email.body.text === undefined
    ? "text/html; charset=UTF-8"
    : `multipart/alternative; ${boundary}`;
}
