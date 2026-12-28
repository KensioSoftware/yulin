import { SimKmsValidationException } from "../../error/sim-kms.error.js";

/**
 * The rotation periods real KMS allows, and the one it defaults to.
 */
const minDays = 90;
const maxDays = 2560;
const defaultDays = 365;

const millisecondsPerDay = 24 * 60 * 60 * 1000;

/**
 * The time between two automatic rotations of a key.
 */
export class SimKmsRotationPeriod {
  constructor(public readonly days = defaultDays) {
    if (!Number.isSafeInteger(days) || days < minDays || days > maxDays) {
      throw new SimKmsValidationException(
        `RotationPeriodInDays must be a whole number between ${String(minDays)} and ${String(maxDays)}`,
      );
    }
  }

  /**
   * When a period starting at an instant ends.
   */
  after(start: Date): Date {
    return new Date(start.getTime() + this.days * millisecondsPerDay);
  }
}
