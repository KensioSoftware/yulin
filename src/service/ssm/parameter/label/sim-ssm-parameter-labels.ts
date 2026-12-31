import { SimSsmParameterVersionLabelLimitExceeded } from "../../error/sim-ssm-version.error.js";

/**
 * The most labels one version of a parameter holds.
 */
const maxLabelsPerVersion = 10;

/**
 * A label is letters, digits, periods, hyphens and underscores, and may not
 * start with a digit. `aws` and `ssm` are reserved prefixes in any case.
 */
const labelPattern = /^(?!\d|aws|ssm)[\w.\-]+$/iv;

/**
 * Which version of one parameter each label points at.
 *
 * A label belongs to one version at a time. Attaching it to another version
 * moves it.
 */
export class SimSsmParameterLabels {
  private readonly versions = new Map<string, number>();

  /**
   * Whether Parameter Store accepts a label of this spelling.
   */
  static isValid(label: string): boolean {
    return labelPattern.test(label);
  }

  /**
   * The version a label points at, if it is attached to one.
   */
  versionFor(label: string): number | undefined {
    return this.versions.get(label);
  }

  /**
   * The labels attached to one version, in the order they were attached.
   */
  of(version: number): readonly string[] {
    return this.versions
      .entries()
      .filter(([, labelled]) => labelled === version)
      .map(([label]) => label)
      .toArray();
  }

  /**
   * Attach labels to a version, moving any that point elsewhere.
   *
   * The limit is checked before any label moves.
   */
  attach(version: number, labels: readonly string[]): void {
    const held = new Set([...this.of(version), ...labels]);

    if (held.size > maxLabelsPerVersion) {
      throw new SimSsmParameterVersionLabelLimitExceeded(
        `A parameter version can have a maximum of ` +
          `${String(maxLabelsPerVersion)} labels, and version ` +
          `${String(version)} would have ${String(held.size)}`,
      );
    }

    for (const label of labels) {
      this.versions.set(label, version);
    }
  }

  /**
   * Take a label off a version, reporting whether it was attached to it.
   */
  detach(version: number, label: string): boolean {
    return this.versions.get(label) === version && this.versions.delete(label);
  }
}
