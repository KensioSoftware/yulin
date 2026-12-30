import { crc32 as zlibCrc32 } from "node:zlib";

/**
 * Compute the CRC-32 checksum of the given bytes, as the zip archive format
 * uses it.
 */
export function crc32(bytes: Uint8Array): number {
  return zlibCrc32(bytes);
}
