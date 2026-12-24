import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import { SimSecretsManagerStagingLabel } from "../secret/sim-secrets-manager-secret-version.js";
import {
  simSecretsManagerRotationSteps,
  type SimSecretsManagerRotationFunctions,
} from "./sim-secrets-manager-rotation-functions.js";
import type { SimSecretsManagerRotation } from "./sim-secrets-manager-rotation.js";
import {
  type SimSecretsManagerRotationRunRequest,
  SimSecretsManagerRotationRunner,
} from "./sim-secrets-manager-rotation-run.js";
import {
  simSecretsManagerPendingVersion,
  simSecretsManagerUnfinishedVersion,
} from "./sim-secrets-manager-unfinished-rotation.js";

interface SimSecretsManagerRotatorProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly functions: SimSecretsManagerRotationFunctions;
  readonly background: BackgroundScheduler;
}

/**
 * Runs the rotations of simulated secrets.
 *
 * A rotation labels a version AWSPENDING before that version has a value, then
 * invokes the rotation function for each step. The function writes the value,
 * and moves AWSCURRENT to the version in the last step.
 *
 * The steps run in the background, after the request that asked for them has
 * been answered. A step that fails ends the rotation and leaves AWSPENDING
 * where it is.
 */
export class SimSecretsManagerRotator {
  private readonly runner: SimSecretsManagerRotationRunner;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimSecretsManagerRotatorProperties) {
    this.runner = new SimSecretsManagerRotationRunner(properties);
    this.background = properties.background;
  }

  /**
   * Refuse a function Secrets Manager cannot invoke for a secret.
   */
  requireInvocable(secret: SimSecretsManagerSecret, functionArn: string): void {
    this.runner.requireInvocable(secret, functionArn);
  }

  /**
   * Rotate a secret, as the version of the given id.
   *
   * A scheduled rotation that finds an earlier one unfinished goes back to
   * that one's version. One that finds the function still running does nothing.
   */
  rotate(secret: SimSecretsManagerSecret, versionId: string): void {
    const { rotation } = secret;

    if (rotation === undefined || rotation.run !== undefined) {
      return;
    }

    const version =
      simSecretsManagerUnfinishedVersion(secret) ??
      simSecretsManagerPendingVersion(secret, versionId, this.background.now());

    this.start({
      secret,
      rotation,
      version,
      steps: simSecretsManagerRotationSteps,
      finished: (): void => {
        if (!version.hasStage(SimSecretsManagerStagingLabel.Current)) {
          throw new Error(
            `The rotation function finished without moving AWSCURRENT to ` +
              `version ${version.versionId}`,
          );
        }

        rotation.lastRotatedDate = this.background.now();
      },
    });
  }

  /**
   * Run the testSecret step alone, against a version holding a copy of the
   * current value.
   *
   * This is how Secrets Manager checks a configuration that does not rotate
   * the secret straight away. The version loses AWSPENDING afterwards, and is
   * removed unless something gave it another label. The rotation dates stay as
   * they were.
   */
  test(
    secret: SimSecretsManagerSecret,
    rotation: SimSecretsManagerRotation,
    versionId: string,
  ): void {
    const version = simSecretsManagerPendingVersion(
      secret,
      versionId,
      this.background.now(),
    );
    const content = secret.versions.current?.content;

    if (content !== undefined) {
      version.setContent(content);
    }

    this.start({
      secret,
      rotation,
      version,
      steps: ["testSecret"],
      ended: (): void => {
        version.removeStage(SimSecretsManagerStagingLabel.Pending);

        if (!version.isLabelled) {
          secret.versions.remove(version);
        }
      },
    });
  }

  private start(request: SimSecretsManagerRotationRunRequest): void {
    this.background.schedule(this.runner.begin(request));
  }
}
