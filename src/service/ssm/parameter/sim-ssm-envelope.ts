import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * The cipher a data key encrypts an advanced parameter's value with.
 */
const algorithm = "aes-256-gcm";
const keyLengthBytes = 2;
const ivLength = 12;
const authTagLength = 16;

/**
 * An advanced tier SecureString value, encrypted under a data key and kept
 * beside that data key's own ciphertext.
 *
 * KMS binds the encryption context to the data key. Opening an envelope as
 * another parameter fails at the KMS call that recovers the key.
 */
export class SimSsmEnvelope {
  public readonly dataKeyCiphertext: Uint8Array;

  private readonly sealed: Buffer;

  private constructor(dataKeyCiphertext: Uint8Array, sealed: Buffer) {
    this.dataKeyCiphertext = dataKeyCiphertext;
    this.sealed = sealed;
  }

  /**
   * Encrypt a value under a data key.
   */
  static seal(
    plaintext: string,
    dataKey: Uint8Array,
    dataKeyCiphertext: Uint8Array,
  ): SimSsmEnvelope {
    const iv = randomBytes(ivLength);
    const cipher = createCipheriv(algorithm, dataKey, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);

    return new SimSsmEnvelope(
      dataKeyCiphertext,
      Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
    );
  }

  /**
   * Read back an envelope from the form a parameter version stores.
   */
  static from(stored: string): SimSsmEnvelope {
    const bytes = Buffer.from(stored, "base64");
    const keyEnd = keyLengthBytes + bytes.readUInt16BE(0);

    return new SimSsmEnvelope(
      Uint8Array.from(bytes.subarray(keyLengthBytes, keyEnd)),
      bytes.subarray(keyEnd),
    );
  }

  /**
   * The form a parameter version stores, and a read without decryption
   * returns.
   */
  get stored(): string {
    const keyLength = Buffer.alloc(keyLengthBytes);

    keyLength.writeUInt16BE(this.dataKeyCiphertext.length);

    return Buffer.concat([
      keyLength,
      this.dataKeyCiphertext,
      this.sealed,
    ]).toString("base64");
  }

  /**
   * Decrypt the value with the data key KMS recovered.
   */
  open(dataKey: Uint8Array): string {
    const tagEnd = ivLength + authTagLength;
    const decipher = createDecipheriv(
      algorithm,
      dataKey,
      this.sealed.subarray(0, ivLength),
    );

    decipher.setAuthTag(this.sealed.subarray(ivLength, tagEnd));

    return Buffer.concat([
      decipher.update(this.sealed.subarray(tagEnd)),
      decipher.final(),
    ]).toString("utf8");
  }
}
