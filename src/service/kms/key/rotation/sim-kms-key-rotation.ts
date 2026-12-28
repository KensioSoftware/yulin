import {
  SimKmsConflictException,
  SimKmsLimitExceededException,
} from "../../error/sim-kms.error.js";
import type { SimKmsKeyMaterial } from "../sim-kms-key-material.js";
import {
  type SimKmsKeyMaterialVersion,
  SimKmsRotationType,
} from "./sim-kms-key-material-version.js";
import type { SimKmsRotationPeriod } from "./sim-kms-rotation-period.js";

/**
 * How many times one key can be rotated on demand.
 */
const maxOnDemandRotations = 25;

/**
 * How close an automatic rotation can be before KMS refuses one on demand.
 */
const conflictMilliseconds = 20 * 60 * 1000;

/**
 * When a key next rotates by itself, and how often it does after that.
 */
export interface SimKmsRotationSchedule {
  readonly period: SimKmsRotationPeriod;
  readonly nextDate: Date;
}

/**
 * The rotation of one simulated KMS key: its schedule and what it has done.
 */
export class SimKmsKeyRotation {
  /**
   * The schedule, while automatic rotation is on.
   */
  public schedule: SimKmsRotationSchedule | undefined;

  constructor(private readonly material: SimKmsKeyMaterial) {}

  /**
   * Every version of the key's material, oldest first. A key whose material
   * cannot rotate is refused.
   */
  versions(): readonly SimKmsKeyMaterialVersion[] {
    return this.material.versions();
  }

  /**
   * Rotate because the schedule said to.
   */
  rotateOnSchedule(date: Date): void {
    this.material.rotate({ date, type: SimKmsRotationType.Automatic });
  }

  /**
   * Rotate because a caller asked, leaving the schedule as it was.
   */
  rotateOnDemand(date: Date): void {
    const { OnDemand: type } = SimKmsRotationType;
    const used = this.versions().filter(
      ({ rotation }) => rotation?.type === type,
    ).length;

    if (used >= maxOnDemandRotations) {
      throw new SimKmsLimitExceededException(
        `A key can be rotated on demand ${String(maxOnDemandRotations)} times, and this one has been`,
      );
    }

    this.refuseNearSchedule(date);
    this.material.rotate({ date, type });
  }

  private refuseNearSchedule(date: Date): void {
    const nextDate = this.schedule?.nextDate.getTime() ?? Infinity;

    if (nextDate - date.getTime() < conflictMilliseconds) {
      throw new SimKmsConflictException(
        "An automatic rotation of this key is due within the next 20 minutes",
      );
    }
  }
}
