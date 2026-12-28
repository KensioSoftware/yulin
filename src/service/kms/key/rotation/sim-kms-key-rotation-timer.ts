import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimKmsKey } from "../sim-kms-key.js";
import type { SimKmsRotationSchedule } from "./sim-kms-key-rotation.js";
import { SimKmsRotationPeriod } from "./sim-kms-rotation-period.js";

/**
 * Rotates keys when simulated time reaches their rotation dates.
 *
 * A key that is disabled or pending deletion misses its date and keeps it.
 * Enabling the key again rotates it there and then, as real KMS does.
 */
export class SimKmsKeyRotationTimer {
  constructor(private readonly background: BackgroundScheduler) {}

  /**
   * Start rotating a key, counting the first period from now.
   */
  start(key: SimKmsKey, period = new SimKmsRotationPeriod()): void {
    this.wait(key, {
      period,
      nextDate: period.after(this.background.now()),
    });
  }

  /**
   * Make up for a rotation the key missed while it could not be used.
   */
  catchUp(key: SimKmsKey): void {
    const { schedule } = key.rotation;
    const now = this.background.now();

    if (schedule !== undefined && schedule.nextDate <= now) {
      this.rotate(key, schedule, now);
    }
  }

  private wait(key: SimKmsKey, schedule: SimKmsRotationSchedule): void {
    key.rotation.schedule = schedule;

    this.background.scheduleAt(schedule.nextDate, () => {
      // Turning rotation off, or changing its period, replaces the schedule
      // and leaves this turn with nothing to do.
      if (key.rotation.schedule === schedule && key.isEnabled) {
        this.rotate(key, schedule, schedule.nextDate);
      }

      return Promise.resolve();
    });
  }

  private rotate(
    key: SimKmsKey,
    { period }: SimKmsRotationSchedule,
    date: Date,
  ): void {
    key.rotation.rotateOnSchedule(date);
    this.wait(key, { period, nextDate: period.after(date) });
  }
}
