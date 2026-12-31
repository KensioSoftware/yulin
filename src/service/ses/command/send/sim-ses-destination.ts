import type { SimSesSentEmailDestination } from "../../email/sim-ses-sent-email.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesDestination } from "./send.command.js";

/** How many To, Cc and Bcc addresses one message can have between them. */
const maximumRecipients = 50;

/**
 * The addresses a request names, by the field each one is in.
 */
export function readSimSesDestination(
  destination: SimSesDestination | undefined,
): SimSesSentEmailDestination {
  return {
    toAddresses: [...(destination?.ToAddresses ?? [])],
    ccAddresses: [...(destination?.CcAddresses ?? [])],
    bccAddresses: [...(destination?.BccAddresses ?? [])],
  };
}

/**
 * Everyone a message is addressed to.
 */
export function simSesRecipients(
  destination: SimSesSentEmailDestination,
): readonly string[] {
  return [
    ...destination.toAddresses,
    ...destination.ccAddresses,
    ...destination.bccAddresses,
  ];
}

/**
 * Everyone a message is addressed to, refusing nobody and too many.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/quotas.html
 */
export function requiredSimSesRecipients(
  destination: SimSesSentEmailDestination,
): readonly string[] {
  const recipients = simSesRecipients(destination);

  if (recipients.length === 0) {
    throw new SimSesBadRequestException(
      "1 validation error detected: Value at 'destination' failed to " +
        "satisfy constraint: Member must have at least one recipient",
    );
  }

  if (recipients.length > maximumRecipients) {
    throw new SimSesBadRequestException(
      `Recipient count exceeds ${String(maximumRecipients)}.`,
    );
  }

  return recipients;
}
