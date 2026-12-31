import type { SimSesMessageHeader } from "../../email/sim-ses-message-parts.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";

/**
 * The headers a message can carry once at most.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/header-fields.html
 */
const singleHeaders: ReadonlySet<string> = new Set([
  "accept-language",
  "acceptlanguage",
  "archived-at",
  "auto-submitted",
  "bounces-to",
  "comments",
  "content-alternative",
  "content-base",
  "content-class",
  "content-description",
  "content-disposition",
  "content-duration",
  "content-id",
  "content-language",
  "content-length",
  "content-location",
  "content-md5",
  "content-transfer-encoding",
  "content-type",
  "date",
  "delivered-to",
  "disposition-notification-options",
  "disposition-notification-to",
  "dkim-signature",
  "domainkey-signature",
  "errors-to",
  "from",
  "importance",
  "in-reply-to",
  "keywords",
  "list-archive",
  "list-help",
  "list-id",
  "list-owner",
  "list-post",
  "list-subscribe",
  "list-unsubscribe",
  "list-unsubscribe-post",
  "message-context",
  "message-id",
  "mime-version",
  "organization",
  "original-from",
  "original-message-id",
  "original-recipient",
  "original-subject",
  "precedence",
  "priority",
  "references",
  "reply-to",
  "return-path",
  "return-receipt-to",
  "sender",
  "sensitivity",
  "solicitation",
  "subject",
  "thread-index",
  "thread-topic",
  "user-agent",
  "vbr-info",
]);

/**
 * Refuse a message that repeats a header SES takes once.
 */
export function refuseRepeatedSimSesHeaders(
  headers: readonly SimSesMessageHeader[],
): void {
  const seen = new Set<string>();

  for (const { name } of headers) {
    const key = name.toLowerCase();

    if (seen.has(key) && singleHeaders.has(key)) {
      throw new SimSesBadRequestException(`Duplicate header '${name}'.`);
    }

    seen.add(key);
  }
}
