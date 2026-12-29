import type { SimCffVersion } from "./sim-cff-version.js";
import type { SimCloudFrontFunctionStage } from "./sim-cff-stage.js";

export type CloudFrontFunctionStatus =
  | "UNPUBLISHED"
  | "UNASSOCIATED"
  | "ASSOCIATED";

/**
 * The versions a CloudFront Function holds. An update replaces the one in
 * DEVELOPMENT, and publishing copies it to LIVE.
 */
export class SimCffVersions {
  readonly #created: SimCffVersion;
  #development: SimCffVersion;
  #live: SimCffVersion | undefined;
  #status: CloudFrontFunctionStatus;

  constructor(created: SimCffVersion, status: CloudFrontFunctionStatus) {
    this.#created = created;
    this.#development = created;
    this.#live = status === "UNPUBLISHED" ? undefined : created;
    this.#status = status;
  }

  /**
   * The status of the version in DEVELOPMENT.
   */
  get status(): CloudFrontFunctionStatus {
    return this.#status;
  }

  /**
   * The version in DEVELOPMENT, which an update replaces.
   */
  get development(): SimCffVersion {
    return this.#development;
  }

  /**
   * The version in LIVE, or none while the Function has never been published.
   */
  get live(): SimCffVersion | undefined {
    return this.#live;
  }

  /**
   * The version a Distribution runs. A Function a Distribution reaches before
   * it has been published runs the version it was created with.
   */
  get running(): SimCffVersion {
    return this.#live ?? this.#created;
  }

  /**
   * Replace the DEVELOPMENT version. A Distribution goes on running LIVE until
   * the new version is published.
   */
  update(version: SimCffVersion): void {
    this.#development = version;
    this.#status = "UNPUBLISHED";
  }

  /**
   * Copy a version to LIVE, which is the DEVELOPMENT one unless another is
   * given.
   */
  publish(version: SimCffVersion = this.#development): Promise<void> {
    this.#live = version;

    if (version === this.#development) {
      this.#status = "UNASSOCIATED";
    }

    return Promise.resolve();
  }

  /**
   * Publish the version the Function was created with, unless a caller has
   * published one already.
   */
  async publishCreated(version: SimCffVersion): Promise<void> {
    if (this.#live === undefined) {
      await this.publish(version);
    }
  }

  /**
   * The status one stage reports. An update waiting to be published leaves the
   * LIVE version published.
   */
  statusIn(stage: SimCloudFrontFunctionStage): CloudFrontFunctionStatus {
    return stage === "LIVE" && this.#status === "UNPUBLISHED"
      ? "UNASSOCIATED"
      : this.#status;
  }
}
