import {
  decodeSimSesBytes,
  decodeSimSesQuotedPrintable,
} from "./sim-ses-mime-encoding.js";

/**
 * `=?charset?encoding?text?=`, which is how a header carries other scripts. The
 * charset may have a language after a `*`.
 */
// oxlint-disable-next-line security/detect-unsafe-regex -- the charset cannot hold the `*` that starts the language
const encodedWord = /=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/giu;

/** An encoded word with another after it. The space between is not text. */
const wordBeforeAnother =
  /(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?[^?]+\?[bq]\?[^?]*\?=)/giu;

/**
 * A header value with its encoded words decoded. The value arrives with one
 * character to a byte, and any bytes outside ASCII are read as UTF-8.
 *
 * https://www.rfc-editor.org/rfc/rfc2047
 */
export function decodeSimSesMimeWords(value: string): string {
  return decodeSimSesBytes(Buffer.from(value, "latin1"), "utf8")
    .replaceAll(wordBeforeAnother, "$1")
    .replaceAll(
      encodedWord,
      (_word, charset: string, encoding: string, text: string) =>
        decodeSimSesBytes(
          encoding.toLowerCase() === "b"
            ? Buffer.from(text, "base64")
            : decodeSimSesQuotedPrintable(text.replaceAll("_", " ")),
          charset,
        ),
    );
}
