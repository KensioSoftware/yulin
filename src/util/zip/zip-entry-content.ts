/**
 * The content of one file in a zip archive, decompressed at most once.
 */
export class ZipEntryContent {
  private held: Buffer | undefined;

  constructor(private readonly decompress: () => Buffer) {}

  /**
   * The file's bytes, decompressed when first asked for.
   */
  bytes(): Buffer {
    this.held ??= this.decompress();

    return this.held;
  }
}
