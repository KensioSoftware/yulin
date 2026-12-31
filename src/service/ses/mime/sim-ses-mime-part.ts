import {
  decodeSimSesBytes,
  decodeSimSesTransferEncoding,
} from "./sim-ses-mime-encoding.js";
import { SimSesMimeHeaders } from "./sim-ses-mime-headers.js";

const headerEnd = /\r?\n\r?\n/u;

/**
 * One part of a MIME message, or the whole of it.
 *
 * https://www.rfc-editor.org/rfc/rfc2046
 */
export class SimSesMimePart {
  readonly headers: SimSesMimeHeaders;

  /** Whether a blank line ends the headers, as it has to in a message. */
  readonly hasBody: boolean;

  readonly #body: string;

  /**
   * The source has one character to a byte.
   */
  constructor(source: string) {
    // A part with no headers of its own starts with the blank line.
    const start = /^\r?\n/u.exec(source);
    const end = start ?? headerEnd.exec(source);

    this.headers = new SimSesMimeHeaders(
      source.slice(0, end?.index ?? source.length),
    );
    this.hasBody = end !== null;
    this.#body = end === null ? "" : source.slice(end.index + end[0].length);
  }

  /**
   * What the part says it holds, which is plain text unless it says otherwise.
   */
  get contentType(): string {
    return this.headers.structured("Content-Type")?.value ?? "text/plain";
  }

  get disposition(): string | undefined {
    return this.headers.structured("Content-Disposition")?.value;
  }

  get fileName(): string | undefined {
    return (
      this.headers
        .structured("Content-Disposition")
        ?.parameters.get("filename") ??
      this.headers.structured("Content-Type")?.parameters.get("name")
    );
  }

  /**
   * Whether this is one of the bodies of the message, and not something
   * attached to it.
   */
  isBody(contentType: string): boolean {
    return (
      this.contentType === contentType &&
      this.disposition !== "attachment" &&
      this.fileName === undefined
    );
  }

  get bytes(): Uint8Array {
    return decodeSimSesTransferEncoding(
      this.#body,
      this.headers.find("Content-Transfer-Encoding"),
    );
  }

  get text(): string {
    return decodeSimSesBytes(
      this.bytes,
      this.headers.structured("Content-Type")?.parameters.get("charset"),
    );
  }

  /**
   * Every part of the message that holds something, with the multipart ones
   * around them taken apart.
   */
  get leaves(): readonly SimSesMimePart[] {
    const boundary = this.headers
      .structured("Content-Type")
      ?.parameters.get("boundary");

    if (boundary === undefined || !this.contentType.startsWith("multipart/")) {
      return [this];
    }

    return this.sections(boundary).flatMap(
      (section) => new SimSesMimePart(section).leaves,
    );
  }

  /**
   * The text between the boundary lines. What comes before the first and after
   * the closing one is for readers that do not know MIME.
   */
  private sections(boundary: string): readonly string[] {
    const sections: string[][] = [];

    for (const line of this.#body.split("\n")) {
      const delimiter = line.trimEnd();

      if (delimiter === `--${boundary}--`) {
        break;
      }

      if (delimiter === `--${boundary}`) {
        sections.push([]);
      } else {
        sections.at(-1)?.push(line);
      }
    }

    // The line break before a boundary belongs to the boundary.
    return sections.map((lines) => lines.join("\n").replace(/\r$/u, ""));
  }
}
