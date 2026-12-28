import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimKmsKey } from "./sim-kms-key.js";
import type { SimKmsKeyStore } from "./sim-kms-key-store.js";

interface SimKmsKeyExpiryProperties {
  readonly keys: SimKmsKeyStore;
  readonly background: BackgroundScheduler;
}

/**
 * Deletes a key once its recovery window runs out.
 *
 * The window is scheduled on the simulation's clock, and advancing simulated
 * time past it takes the key, its aliases and every ciphertext made under it.
 */
export class SimKmsKeyExpiry {
  private readonly keys: SimKmsKeyStore;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimKmsKeyExpiryProperties) {
    this.keys = properties.keys;
    this.background = properties.background;
  }

  /**
   * Arrange for a key to be gone once its deletion date arrives.
   *
   * CancelKeyDeletion clears the date the key holds, and a later
   * ScheduleKeyDeletion sets another. Either leaves this turn with nothing to
   * do.
   */
  scheduleRemoval(key: SimKmsKey, deletionDate: Date): void {
    this.background.scheduleAt(deletionDate, () => {
      if (key.deletionDate === deletionDate) {
        this.keys.remove(key);
      }

      return Promise.resolve();
    });
  }
}
