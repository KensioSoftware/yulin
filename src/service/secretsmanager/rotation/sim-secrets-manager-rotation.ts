import type {
  SimSecretsManagerRotationRules,
  SimSecretsManagerRotationWindow,
} from "./sim-secrets-manager-rotation-rules.js";

interface SimSecretsManagerRotationProperties {
  readonly functionArn: string;
  readonly rules?: SimSecretsManagerRotationRules | undefined;
  readonly lastRotatedDate?: Date | undefined;
}

/**
 * One rotation in progress, named by the version it is making.
 */
export interface SimSecretsManagerRotationRun {
  readonly versionId: string;
}

/**
 * How one secret rotates, and how its rotations have gone.
 */
export class SimSecretsManagerRotation {
  public readonly functionArn: string;
  public readonly rules: SimSecretsManagerRotationRules | undefined;

  /**
   * Whether rotation is turned on. CancelRotateSecret turns it off and keeps
   * the function and the rules.
   */
  public enabled = true;

  public lastRotatedDate: Date | undefined;

  /**
   * The window the next scheduled rotation happens in.
   */
  public nextWindow: SimSecretsManagerRotationWindow | undefined;

  /**
   * The rotation in progress, if there is one.
   */
  public run: SimSecretsManagerRotationRun | undefined;

  /**
   * Why the last rotation failed. A successful rotation clears it.
   *
   * RotateSecret answers before the rotation function runs, so real Secrets
   * Manager reports a failure in CloudTrail and in the function's own logs.
   * This is where a test can read it.
   */
  public lastFailure: Error | undefined;

  constructor(properties: SimSecretsManagerRotationProperties) {
    this.functionArn = properties.functionArn;
    this.rules = properties.rules;
    this.lastRotatedDate = properties.lastRotatedDate;
  }

  /**
   * Turn rotation off, and let go of a rotation in progress.
   */
  cancel(): void {
    this.enabled = false;
    this.nextWindow = undefined;
    this.run = undefined;
  }
}
