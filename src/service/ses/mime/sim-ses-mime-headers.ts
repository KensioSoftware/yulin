import type { SimSesMessageHeader } from "../email/sim-ses-message-parts.js";
import { simSesMimeAddresses } from "./sim-ses-mime-addresses.js";
import { simSesMimeParameters } from "./sim-ses-mime-parameters.js";
import { decodeSimSesMimeWords } from "./sim-ses-mime-words.js";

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

  /** The headers with their encoded words left as they are. */
  readonly #written: readonly SimSesMessageHeader[];

  constructor(source: string) {
    this.#written = source
      .replaceAll(/\r?\n[ \t]+/gu, " ")
      .split(/\r?\n/u)
      .flatMap((line) => headerLine(line));
    this.all = this.#written.map(({ name, value }) => ({
      name,
      value: decodeSimSesMimeWords(value),
    }));
  }

  /**
   * The first header of a name, with any encoded words in it decoded.
   */
  find(name: string): string | undefined {
    return named(this.all, name);
  }

  /**
   * The addresses of a header such as `To`.
   *
   * They are told apart before anything is decoded. A comma in an encoded
   * display name separates nothing.
   */
  addresses(name: string): readonly string[] {
    return simSesMimeAddresses(named(this.#written, name)).map((address) =>
      decodeSimSesMimeWords(address),
    );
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

    return {
      value: value.trim().toLowerCase(),
      parameters: simSesMimeParameters(header),
    };
  }
}

function named(
  headers: readonly SimSesMessageHeader[],
  name: string,
): string | undefined {
  const wanted = name.toLowerCase();

  return headers.find((header) => header.name.toLowerCase() === wanted)?.value;
}

function headerLine(line: string): readonly SimSesMessageHeader[] {
  const colon = line.indexOf(":");

  if (colon <= 0) {
    return [];
  }

  return [
    { name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() },
  ];
}
