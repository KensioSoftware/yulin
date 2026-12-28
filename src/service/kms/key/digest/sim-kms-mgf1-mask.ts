import { createHash } from "node:crypto";

/**
 * The MGF1 mask of RFC 8017 appendix B.2.1, seeded by a hash.
 */
export class SimKmsMgf1Mask {
  constructor(
    private readonly hashName: string,
    private readonly seed: Uint8Array,
  ) {}

  /**
   * Apply the mask to a block, clearing the one top bit a KMS modulus leaves
   * unused. Applying it twice gives back what it started from.
   */
  applyTo(block: Uint8Array): Buffer {
    const blockCount = Math.ceil(block.length / this.seed.length);
    const mask = Buffer.concat(
      Array.from({ length: blockCount }, (_, index) => this.maskBlock(index)),
    );
    const result = Buffer.from(
      block.map((byte, at) => byte ^ mask.readUInt8(at)),
    );
    result.writeUInt8(result.readUInt8(0) & 0x7f, 0);

    return result;
  }

  private maskBlock(index: number): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(index);

    return createHash(this.hashName).update(this.seed).update(counter).digest();
  }
}
