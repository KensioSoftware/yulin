import type { SimSesSentEmailAttachment } from "../../email/sim-ses-sent-email.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesAttachment } from "./send.command.js";

/**
 * Read and validate the attachments of a simple or templated message.
 */
export function readSimSesAttachments(
  attachments: readonly SimSesAttachment[] | undefined,
  contentKind: "simple" | "template",
): readonly SimSesSentEmailAttachment[] {
  return (attachments ?? []).map((attachment, index) => {
    const path = `content.${contentKind}.attachments.${String(index)}`;

    if (attachment.RawContent === undefined) {
      throw missingMember(`${path}.rawContent`);
    }

    if (attachment.FileName === undefined) {
      throw missingMember(`${path}.fileName`);
    }

    return {
      rawContent: Uint8Array.from(attachment.RawContent),
      fileName: attachment.FileName,
      contentType: attachment.ContentType,
      contentDisposition: attachment.ContentDisposition,
      contentDescription: attachment.ContentDescription,
      contentId: attachment.ContentId,
      contentTransferEncoding: attachment.ContentTransferEncoding,
    };
  });
}

function missingMember(path: string): SimSesBadRequestException {
  return new SimSesBadRequestException(
    `1 validation error detected: Value at '${path}' failed to satisfy ` +
      `constraint: Member must not be null`,
  );
}
