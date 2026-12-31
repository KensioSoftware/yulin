import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import { readSimSesAttachments } from "./sim-ses-attachments.js";
import { readSimSesMessageHeaders } from "./sim-ses-message-headers.js";
import type { SimSesReadContent } from "./sim-ses-read-content.js";
import type { SimSesMessage } from "./send.command.js";

/**
 * Read a message a send wrote out in full, refusing what real SES refuses and
 * what this simulation does not model.
 *
 * The subject and a body are both required, as they are on real SES, so a send
 * missing either fails here rather than recording a message an account would
 * not have accepted.
 */
export function readSimSesSimpleMessage(
  message: SimSesMessage,
): SimSesReadContent {
  const subject = message.Subject?.Data;

  if (subject === undefined) {
    throw new SimSesBadRequestException(
      "1 validation error detected: Value at 'content.simple.subject' " +
        "failed to satisfy constraint: Member must not be null",
    );
  }

  const text = message.Body?.Text?.Data;
  const html = message.Body?.Html?.Data;

  if (text === undefined && html === undefined) {
    throw new SimSesBadRequestException(
      "1 validation error detected: Value at 'content.simple.body' failed " +
        "to satisfy constraint: Member must specify Text or Html",
    );
  }

  return {
    subject,
    body: { text, html },
    attachments: readSimSesAttachments(message.Attachments, "simple"),
    headers: readSimSesMessageHeaders(message.Headers),
    templateName: undefined,
    templateData: undefined,
  };
}
