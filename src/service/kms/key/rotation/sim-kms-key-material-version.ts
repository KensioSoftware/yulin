import { randomBytes } from "node:crypto";

/**
 * How a key came to rotate, as ListKeyRotations reports it.
 */
export const SimKmsRotationType = {
  Automatic: "AUTOMATIC",
  OnDemand: "ON_DEMAND",
} as const;

export type SimKmsRotationType =
  (typeof SimKmsRotationType)[keyof typeof SimKmsRotationType];

/**
 * The rotation that brought a version of a key's material into use.
 */
export interface SimKmsRotationRecord {
  readonly date: Date;
  readonly type: SimKmsRotationType;
}

/**
 * One version of a key's material, as KMS identifies it to a caller.
 *
 * The first version has no rotation behind it.
 */
export class SimKmsKeyMaterialVersion {
  /**
   * Real material IDs are 64 hexadecimal characters.
   */
  public readonly keyMaterialId = randomBytes(32).toString("hex");

  constructor(public readonly rotation?: SimKmsRotationRecord) {}
}
