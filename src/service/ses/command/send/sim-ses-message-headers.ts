import type { SimSesMessageHeader } from "../../email/sim-ses-message-parts.js";
import { SimSesBadRequestException } from "../../error/sim-ses.error.js";
import type { SimSesMessageHeaderInput } from "./send.command.js";
import { refuseRepeatedSimSesHeaders } from "./sim-ses-single-headers.js";

/**
 * The headers SES writes itself, which a message cannot carry as custom ones.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/header-fields.html
 */
const reservedHeaders = new Set([
  "bcc",
  "cc",
  "content-disposition",
  "content-type",
  "date",
  "from",
  "message-id",
  "mime-version",
  "reply-to",
  "return-path",
  "subject",
  "to",
]);

const namePattern = /^[!-9;-@A-~]{1,126}$/u;
const valuePattern = /^[ -~]{1,995}$/u;

/** How long the name and value of one header can be together. */
const maximumLength = 996;

/**
 * Read the custom headers of a simple or templated message.
 */
export function readSimSesMessageHeaders(
  headers: readonly SimSesMessageHeaderInput[] | undefined,
): readonly SimSesMessageHeader[] {
  const read = (headers ?? []).map((header) => {
    const name = header.Name ?? "";

    if (!namePattern.test(name)) {
      throw new SimSesBadRequestException(`Invalid header name <${name}>.`);
    }

    if (reservedHeaders.has(name.toLowerCase())) {
      throw new SimSesBadRequestException(
        `Header <${name}> is set by SES and cannot be a custom header.`,
      );
    }

    const value = header.Value ?? "";

    if (
      !valuePattern.test(value) ||
      name.length + value.length > maximumLength
    ) {
      throw new SimSesBadRequestException(
        `Invalid value for header <${name}>.`,
      );
    }

    return { name, value };
  });

  refuseRepeatedSimSesHeaders(read);

  return read;
}
