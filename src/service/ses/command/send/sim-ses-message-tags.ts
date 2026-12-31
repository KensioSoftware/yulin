import type { SimSesMessageTag } from "../../email/sim-ses-message-parts.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesMessageTagInput } from "./send.command.js";

const tagPattern = /^[\w-]{1,256}$/u;

/** The two names with SES's own prefix that a sender may still use. */
const feedbackIdTags = new Set(["ses:feedback-id-a", "ses:feedback-id-b"]);

/**
 * Read the message tags of a request.
 *
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_MessageTag.html
 */
export function readSimSesMessageTags(
  tags: readonly SimSesMessageTagInput[] | undefined,
): readonly SimSesMessageTag[] {
  return (tags ?? []).map((tag) =>
    requiredSimSesMessageTag(tag.Name ?? "", tag.Value ?? ""),
  );
}

/**
 * One message tag, refusing characters SES does not take.
 */
export function requiredSimSesMessageTag(
  name: string,
  value: string,
): SimSesMessageTag {
  if (!tagPattern.test(name) && !feedbackIdTags.has(name)) {
    throw invalidTag("name", name);
  }

  if (!tagPattern.test(value)) {
    throw invalidTag("value", value);
  }

  return { name, value };
}

function invalidTag(part: string, value: string): SimSesBadRequestException {
  return new SimSesBadRequestException(
    `Invalid tag ${part} <${value}>: only alphanumeric ASCII characters, '_', ` +
      `and '-' are allowed, up to 256 of them.`,
  );
}
