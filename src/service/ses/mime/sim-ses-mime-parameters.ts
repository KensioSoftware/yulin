import { decodeSimSesBytes } from "./sim-ses-mime-encoding.js";

/** One `; name=value` of a structured header, with the value quoted or not. */
const parameterPattern =
  /;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/gu;

/** A name, the number of the section it holds, and whether it is encoded. */
// oxlint-disable-next-line security/detect-unsafe-regex -- each part starts with a different character
const namePattern = /^([^*]+)(?:\*(\d+))?(\*)?$/u;

/** `charset'language'` in front of an encoded value. */
const charsetPattern = /^([^']*)'[^']*'/u;

interface SimSesMimeParameterSection {
  readonly name: string;

  /** Where the text goes in the value. A plain value in one piece has none. */
  readonly index: number | undefined;
  readonly isEncoded: boolean;
  readonly text: string;
}

/**
 * The parameters of a structured header, by lower case name.
 *
 * A long value may be split into numbered sections, and a value in another
 * script is percent-encoded. Either one wins over a plain value of the same
 * name, which is there for readers that cannot decode it.
 *
 * https://www.rfc-editor.org/rfc/rfc2231
 */
export function simSesMimeParameters(
  header: string,
): ReadonlyMap<string, string> {
  const sections = header
    .matchAll(parameterPattern)
    .flatMap(([, key = "", quoted, plain]) =>
      section(key, quoted?.replaceAll(/\\(.)/gu, "$1") ?? plain ?? ""),
    )
    .toArray();

  return new Map(
    sections.map(({ name, text }) => [
      name,
      joined(sections.filter((other) => other.name === name)) ?? text,
    ]),
  );
}

function section(
  key: string,
  text: string,
): readonly SimSesMimeParameterSection[] {
  const match = namePattern.exec(key);

  if (match === null) {
    return [];
  }

  const [, name = "", number, encoded] = match;
  const isEncoded = encoded !== undefined;
  const index = number ?? (isEncoded ? "0" : undefined);

  return [
    {
      name: name.toLowerCase(),
      index: index === undefined ? undefined : Number(index),
      isEncoded,
      text,
    },
  ];
}

/**
 * The value the sections make, or nothing where there is only a plain one.
 */
function joined(
  sections: readonly SimSesMimeParameterSection[],
): string | undefined {
  const ordered = sections
    .filter(({ index }) => index !== undefined)
    .toSorted((one, other) => Number(one.index) - Number(other.index));
  const [first, ...rest] = ordered;

  if (first === undefined) {
    return undefined;
  }

  const [prefix = "", charset] =
    (first.isEncoded ? charsetPattern.exec(first.text) : null) ?? [];
  const pieces = [{ ...first, text: first.text.slice(prefix.length) }, ...rest];

  return decodeSimSesBytes(
    Buffer.concat(pieces.map((piece) => sectionBytes(piece))),
    charset,
  );
}

function sectionBytes(piece: SimSesMimeParameterSection): Uint8Array {
  if (!piece.isEncoded) {
    return Buffer.from(piece.text);
  }

  return Buffer.from(
    piece.text.replaceAll(/%([\da-f]{2})/giu, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    ),
    "latin1",
  );
}
