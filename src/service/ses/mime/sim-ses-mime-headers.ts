import type { SimSesMessageHeader } from "../email/sim-ses-message-parts.js";
import {
  decodeSimSesBytes,
  decodeSimSesQuotedPrintable,
} from "./sim-ses-mime-encoding.js";

/** `=?charset?encoding?text?=`, which is how a header carries other scripts. */
const encodedWord = /=\?([^?]+)\?([bq])\?([^?]*)\?=/giu;

/** The space between two encoded words, which is not part of the text. */
const betweenEncodedWords = /(\?=)\s+(?==\?)/gu;

/** One `; name=value` of a structured header, with the value quoted or not. */
const parameterPattern =
  /;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/gu;

/**
 * A structured header such as `text/plain; charset=utf-8`, taken apart.
 */
export interface SimSesMimeHeaderValue {
  /** The value before the parameters, in lower case. */
  readonly value: string;
  readonly parameters: ReadonlyMap<string, string>;
}

/**
 * The headers of one MIME part, in the order they were written.
 */
export class SimSesMimeHeaders {
  readonly all: readonly SimSesMessageHeader[];

  constructor(source: string) {
    this.all = source
      .replaceAll(/\r?\n[ \t]+/gu, " ")
      .split(/\r?\n/u)
      .flatMap((line) => headerLine(line));
  }

  /**
   * The first header of a name, with any encoded words in it decoded.
   */
  find(name: string): string | undefined {
    const wanted = name.toLowerCase();

    return this.all.find((header) => header.name.toLowerCase() === wanted)
      ?.value;
  }

  /**
   * A structured header, or nothing where the part does not have it.
   */
  structured(name: string): SimSesMimeHeaderValue | undefined {
    const header = this.find(name);

    if (header === undefined) {
      return undefined;
    }

    const [value = ""] = header.split(";", 1);
    const parameters = new Map<string, string>();

    for (const [, key = "", quoted, plain] of header.matchAll(
      parameterPattern,
    )) {
      const text = quoted?.replaceAll(/\\(.)/gu, "$1") ?? plain ?? "";
      const isExtended = key.endsWith("*");

      parameters.set(
        key.toLowerCase().replace(/\*$/u, ""),
        isExtended ? extendedParameter(text) : text,
      );
    }

    return { value: value.trim().toLowerCase(), parameters };
  }
}

function headerLine(line: string): readonly SimSesMessageHeader[] {
  const colon = line.indexOf(":");

  if (colon <= 0) {
    return [];
  }

  return [
    {
      name: line.slice(0, colon).trim(),
      value: decodedWords(line.slice(colon + 1).trim()),
    },
  ];
}

/**
 * A header value with its encoded words decoded. The value arrives with one
 * character to a byte, and any bytes outside ASCII are read as UTF-8.
 *
 * https://www.rfc-editor.org/rfc/rfc2047
 */
function decodedWords(value: string): string {
  return decodeSimSesBytes(Buffer.from(value, "latin1"), "utf8")
    .replaceAll(betweenEncodedWords, "$1")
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

/**
 * A parameter written as `charset'language'percent-encoded`.
 *
 * https://www.rfc-editor.org/rfc/rfc5987
 */
function extendedParameter(text: string): string {
  const [charset = "", , encoded = ""] = text.split("'", 3);

  return decodeSimSesBytes(
    decodeSimSesQuotedPrintable(encoded.replaceAll("%", "=")),
    charset,
  );
}
