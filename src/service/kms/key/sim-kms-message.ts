/**
 * What a Sign or Verify request asks about: a whole message, or the digest of
 * one the caller hashed itself.
 */
export interface SimKmsMessage {
  readonly bytes: Uint8Array;
  readonly isDigest: boolean;
}
