import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerLimitExceededException,
} from "../error/sim-secrets-manager.error.js";
import {
  type SimSecretsManagerSecretVersion,
  SimSecretsManagerStagingLabel,
} from "./sim-secrets-manager-secret-version.js";

const mostLabels = 20;

/**
 * The versions of one simulated secret, and how staging labels move between
 * them.
 *
 * The label rules are the interesting part of Secrets Manager's data model and
 * they belong together: a label names exactly one version at a time, and
 * making a version current demotes the one that was.
 */
export class SimSecretsManagerSecretVersions {
  private readonly versions = new Map<string, SimSecretsManagerSecretVersion>();

  /**
   * Store a version and give it the staging labels it was written with.
   */
  add(
    version: SimSecretsManagerSecretVersion,
    stages: readonly string[],
  ): void {
    this.versions.set(version.versionId, version);

    for (const stage of stages) {
      this.moveStage(stage, version);
    }
  }

  /**
   * Every version, oldest first.
   */
  get all(): readonly SimSecretsManagerSecretVersion[] {
    return this.versions.values().toArray();
  }

  /**
   * Forget a version.
   */
  remove(version: SimSecretsManagerSecretVersion): void {
    this.versions.delete(version.versionId);
  }

  /**
   * Find a version by its version id.
   */
  byId(versionId: string): SimSecretsManagerSecretVersion | undefined {
    return this.versions.get(versionId);
  }

  /**
   * Find the version a staging label currently names.
   */
  byStage(label: string): SimSecretsManagerSecretVersion | undefined {
    return this.versions.values().find((version) => version.hasStage(label));
  }

  /**
   * The version AWSCURRENT names, which is what a plain read returns.
   */
  get current(): SimSecretsManagerSecretVersion | undefined {
    return this.byStage(SimSecretsManagerStagingLabel.Current);
  }

  /**
   * The version ids carrying at least one staging label, as DescribeSecret
   * reports them.
   *
   * Versions that have lost every label are left out, because that is how real
   * Secrets Manager reports a version on its way out of existence.
   */
  versionIdsToStages(): Record<string, string[]> {
    const entries = this.versions
      .values()
      .filter((version) => version.isLabelled)
      .map((version): [string, string[]] => [
        version.versionId,
        [...version.stages],
      ]);

    return Object.fromEntries(entries);
  }

  /**
   * The staging labels a new version is written with.
   *
   * The first version of a secret is always current, whatever labels the
   * request names.
   */
  stagesToWrite(
    requested: readonly string[] = [SimSecretsManagerStagingLabel.Current],
  ): readonly string[] {
    if (requested.length === 0) {
      throw new SimSecretsManagerInvalidParameterException(
        "VersionStages must name at least one staging label",
      );
    }

    const stages =
      this.current === undefined
        ? [...requested, SimSecretsManagerStagingLabel.Current]
        : requested;

    this.requireRoomFor(stages);

    return stages;
  }

  /**
   * Refuse labels that would take the secret past its quota.
   *
   * The quota covers the labels of every version together. A label that is
   * already on some version only moves. Taking AWSCURRENT from another version
   * gives that version AWSPREVIOUS, and that label counts too.
   */
  requireRoomFor(
    stages: readonly string[],
    version?: SimSecretsManagerSecretVersion,
  ): void {
    const labels = new Set([
      ...this.all.flatMap((stored) => stored.stages),
      ...stages,
    ]);

    if (
      stages.includes(SimSecretsManagerStagingLabel.Current) &&
      this.current !== undefined &&
      this.current !== version
    ) {
      labels.add(SimSecretsManagerStagingLabel.Previous);
    }

    if (labels.size > mostLabels) {
      throw new SimSecretsManagerLimitExceededException(
        `A secret has at most ${String(mostLabels)} staging labels across ` +
          `all of its versions`,
      );
    }
  }

  /**
   * Attach a staging label to one version, taking it off whichever version
   * held it before.
   *
   * Making a version current is the one move with a consequence of its own:
   * the version that was current becomes AWSPREVIOUS, and whatever was
   * AWSPREVIOUS loses the label.
   */
  moveStage(label: string, version: SimSecretsManagerSecretVersion): void {
    if (label === SimSecretsManagerStagingLabel.Current) {
      this.demoteCurrent(version);
    }

    for (const other of this.versions.values()) {
      other.removeStage(label);
    }

    version.addStage(label);
  }

  private demoteCurrent(incoming: SimSecretsManagerSecretVersion): void {
    const outgoing = this.current;

    if (outgoing === undefined || outgoing === incoming) {
      return;
    }

    const previous = this.byStage(SimSecretsManagerStagingLabel.Previous);
    previous?.removeStage(SimSecretsManagerStagingLabel.Previous);

    outgoing.addStage(SimSecretsManagerStagingLabel.Previous);
  }
}
