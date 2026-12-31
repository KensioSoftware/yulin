import { simWafUrlDecode } from "../sim-waf-url-decode.js";

/** The single-letter escapes of C and JavaScript. */
const letterEscapes = new Map<string, string>([
  ["a", "\u{7}"],
  ["b", "\b"],
  ["f", "\f"],
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
  ["v", "\v"],
]);

/**
 * Decode the CSS 2 escapes in a value.
 *
 * Only the low byte of a code is used. A backslash before anything that is no
 * hexadecimal digit is dropped, which turns `ja\vascript` into `javascript`.
 */
export function simWafCssDecode(value: string): string {
  return value.replaceAll(
    /\\(?:([\da-f]{1,6})\s?|(\n)|([\s\S]))/giu,
    (_, code?: string, newline?: string, character?: string) => {
      if (code !== undefined) {
        return lowByte(code);
      }

      return newline === undefined ? textOf(character) : "";
    },
  );
}

/**
 * Decode the ANSI C escapes in a value, leaving one that is not valid as it
 * stands.
 */
export function simWafEscapeSequenceDecode(value: string): string {
  return value.replaceAll(
    /\\(?:x([\dA-Fa-f]{2})|([0-7]{1,3})|([abfnrtv])|(["'?\\]))/gu,
    (_, hex?: string, octal?: string, letter?: string, mark?: string) =>
      numericEscape(hex, octal) ??
      letterEscapes.get(textOf(letter)) ??
      textOf(mark),
  );
}

/**
 * Decode the JavaScript escapes in a value. An escape JavaScript has no
 * meaning for is the character after its backslash.
 */
export function simWafJsDecode(value: string): string {
  return decodeJs(
    value,
    (character) => letterEscapes.get(character) ?? character,
  );
}

/**
 * Decode the JavaScript escapes in a value while leaving a Windows file path
 * as it is.
 *
 * A backslash before a letter is kept. A backslash before another backslash, a
 * slash or a quote is dropped.
 */
export function simWafJsDecodeExtended(value: string): string {
  return decodeJs(value, (character) =>
    String.raw`\/'"`.includes(character) ? character : `\\${character}`,
  );
}

/**
 * Decode percent escapes along with the `%uHHHH` form Microsoft servers take.
 */
export function simWafUrlDecodeUnicode(value: string): string {
  return value
    .split(/(%u[\da-f]{4})/iu)
    .map((part) =>
      /^%u[\da-f]{4}$/iu.test(part)
        ? lowByte(part.slice(2))
        : simWafUrlDecode(part),
    )
    .join("");
}

function decodeJs(
  value: string,
  character: (escaped: string) => string,
): string {
  return value.replaceAll(
    /\\(?:u([\da-f]{4})|x([\da-f]{2})|([0-7]{1,3})|([\s\S]))/giu,
    (_, unicode?: string, hex?: string, octal?: string, escaped?: string) =>
      unicode === undefined
        ? (numericEscape(hex, octal) ?? character(textOf(escaped)))
        : lowByte(unicode),
  );
}

function numericEscape(
  hex: string | undefined,
  octal: string | undefined,
): string | undefined {
  if (hex !== undefined) {
    return String.fromCodePoint(Number.parseInt(hex, 16));
  }

  return octal === undefined
    ? undefined
    : String.fromCodePoint(Number.parseInt(octal, 8) % 256);
}

/**
 * The character a hexadecimal code stands for, by its low byte.
 *
 * A code in the full-width ASCII range from FF01 to FF5E is the ASCII
 * character it is the wide form of. Any other loses its higher bytes.
 */
function lowByte(code: string): string {
  const value = Number.parseInt(code, 16);

  return String.fromCodePoint(
    value >= 0xff_01 && value <= 0xff_5e ? value - 0xfe_e0 : value % 256,
  );
}

/** What a group of the expression held, or an empty string for none. */
function textOf(group = ""): string {
  return group;
}
