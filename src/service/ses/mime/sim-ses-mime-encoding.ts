/**
 * Turn quoted-printable text back into the bytes it stands for.
 *
 * https://www.rfc-editor.org/rfc/rfc2045#section-6.7
 */
export function decodeSimSesQuotedPrintable(text: string): Uint8Array {
  const unwrapped = text.replaceAll(/[ \t]*=\r?\n/gu, "");
  const decoded = unwrapped.replaceAll(/=([\da-f]{2})/giu, (_, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );

  return Buffer.from(decoded, "latin1");
}

/**
 * The bytes of a MIME part, with its transfer encoding undone.
 */
export function decodeSimSesTransferEncoding(
  body: string,
  encoding = "7bit",
): Uint8Array {
  switch (encoding.toLowerCase()) {
    case "base64": {
      return Uint8Array.from(Buffer.from(body, "base64"));
    }
    case "quoted-printable": {
      return Uint8Array.from(decodeSimSesQuotedPrintable(body));
    }
    default: {
      return Uint8Array.from(Buffer.from(body, "latin1"));
    }
  }
}

/**
 * Read bytes as text. A charset nothing here knows is read as UTF-8.
 */
export function decodeSimSesBytes(bytes: Uint8Array, charset = "utf8"): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
