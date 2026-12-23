import { randomUUID } from "node:crypto";
import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretStore } from "../secret/sim-secrets-manager-secret-store.js";
import type { SimSecretsManagerValueChanges } from "../secret/sim-secrets-manager-version-writer.js";
import type { SimSecretsManagerRotationWindow } from "./sim-secrets-manager-rotation-rules.js";
import type { SimSecretsManagerRotator } from "./sim-secrets-manager-rotator.js";

interface SimSecretsManagerRotationTimerProperties {
  readonly secrets: SimSecretsManagerSecretStore;
  readonly rotator: SimSecretsManagerRotator;
  readonly background: BackgroundScheduler;
}

/**
 * Rotates secrets when simulated time reaches their rotation windows.
 *
 * Real Secrets Manager rotates at some point within the window. The simulation
 * rotates as the window opens.
 */
export class SimSecretsManagerRotationTimer implements SimSecretsManagerValueChanges {
  private readonly secrets: SimSecretsManagerSecretStore;
  private readonly rotator: SimSecretsManagerRotator;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimSecretsManagerRotationTimerProperties) {
    this.secrets = properties.secrets;
    this.rotator = properties.rotator;
    this.background = properties.background;
  }

  /**
   * Count the next rotation from a change to the secret's value, where its
   * rules count from the last change.
   */
  valueChanged(secret: SimSecretsManagerSecret): void {
    if (secret.rotation?.rules?.countsFromLastChange === true) {
      this.arm(secret);
    }
  }

  /**
   * Wait for the first rotation window after an instant.
   */
  arm(
    secret: SimSecretsManagerSecret,
    from: Date = this.background.now(),
  ): void {
    const { rotation } = secret;

    if (rotation?.enabled !== true) {
      return;
    }

    const window = rotation.rules?.windowAfter(from);
    rotation.nextWindow = window;

    if (window !== undefined) {
      this.background.scheduleAt(window.opens, () => {
        this.open(secret, window);

        return Promise.resolve();
      });
    }
  }

  /**
   * Rotate a secret whose window has opened, and wait for the next one.
   *
   * A window the secret is no longer waiting for is left alone. That is what
   * happens to the old window when the rules change, when rotation is
   * cancelled or when the secret is gone.
   */
  private open(
    secret: SimSecretsManagerSecret,
    window: SimSecretsManagerRotationWindow,
  ): void {
    if (
      secret.rotation?.nextWindow !== window ||
      this.secrets.findByArn(secret.arn.value) !== secret
    ) {
      return;
    }

    this.arm(secret, window.opens);

    if (!secret.isScheduledForDeletion) {
      this.rotator.rotate(secret, randomUUID());
    }
  }
}
