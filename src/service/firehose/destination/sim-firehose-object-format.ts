import { gzipSync } from "node:zlib";

import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseUnsimulatedFeature,
} from "../error/sim-firehose.error.js";

/**
 * The compressions this simulation writes an Object with.
 */
export type SimFirehoseCompression = "UNCOMPRESSED" | "GZIP";

/**
 * Compressions real Firehose has and this simulation does not.
 */
export const simFirehoseUnsimulatedCompressions: ReadonlySet<string> = new Set([
  "ZIP",
  "Snappy",
  "HADOOP_SNAPPY",
]);

const greatestExtensionLength = 128;

const extensionPattern = /^(?:|\.[0-9a-z!\-_.*'\(\)]+)$/v;

/**
 * How a destination writes the bytes of an Object, and what it puts on the end
 * of the key.
 *
 * A compressed Object gets the extension of its compression, and a
 * `FileExtension` replaces that.
 */
export class SimFirehoseObjectFormat {
  public readonly compression: SimFirehoseCompression;
  public readonly fileExtension: string | undefined;

  constructor(compression = "UNCOMPRESSED", fileExtension?: string) {
    this.compression = requireCompression(compression);
    this.fileExtension = fileExtension;

    if (
      fileExtension !== undefined &&
      (fileExtension.length > greatestExtensionLength ||
        !extensionPattern.test(fileExtension))
    ) {
      throw new SimFirehoseInvalidArgumentException(
        `FileExtension ${fileExtension} has to be a full stop followed by ` +
          "lower case letters, digits or any of !-_.*'()",
      );
    }
  }

  /**
   * What goes on the end of an Object's key.
   */
  get keySuffix(): string {
    return this.fileExtension ?? (this.compression === "GZIP" ? ".gz" : "");
  }

  /**
   * The bytes an Object holds for the records delivered in it.
   */
  encode(body: Uint8Array): Uint8Array {
    return this.compression === "GZIP" ? gzipSync(body) : body;
  }
}

function requireCompression(value: string): SimFirehoseCompression {
  if (value === "UNCOMPRESSED" || value === "GZIP") {
    return value;
  }

  if (simFirehoseUnsimulatedCompressions.has(value)) {
    throw new SimFirehoseUnsimulatedFeature(
      `Simulated Kinesis Data Firehose does not compress with ${value}. It ` +
        "delivers UNCOMPRESSED and GZIP Objects.",
    );
  }

  throw new SimFirehoseInvalidArgumentException(
    `CompressionFormat ${value} is not one Firehose has`,
  );
}
