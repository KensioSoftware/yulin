/**
 * The largest message a WebSocket API carries, in bytes.
 *
 * AWS gives the quota as 128 KB. Reading that as 131,072 bytes is inferred.
 */
const maximumMessageBytes = 128 * 1024;

/**
 * Whether a message is over the size API Gateway carries, in either
 * direction.
 */
export function isSimWebSocketMessageTooLarge(
  message: string | Uint8Array,
): boolean {
  return Buffer.byteLength(message) > maximumMessageBytes;
}
