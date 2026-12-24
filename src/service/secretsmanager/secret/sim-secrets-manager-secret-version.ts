import type { SimSecretsManagerEncryptedValue } from "./sim-secrets-manager-encrypted-value.js";

/**
 * The staging labels Secrets Manager gives a meaning of its own.
 *
 * Any other label is a custom one, which real Secrets Manager also allows and
 * treats as a plain marker.
 */
export const SimSecretsManagerStagingLabel = {
  Current: "AWSCURRENT",
  Previous: "AWSPREVIOUS",
  Pending: "AWSPENDING",
} as const;

export type SimSecretsManagerStagingLabel =
  (typeof SimSecretsManagerStagingLabel)[keyof typeof SimSecretsManagerStagingLabel];

/**
 * The value of a version and what it was encrypted under.
 */
export interface SimSecretsManagerVersionContent {
  readonly value: SimSecretsManagerEncryptedValue;

  /**
   * The KMS key the request named, or undefined for the
   * `aws/secretsmanager` managed key.
   */
  readonly kmsKeyId?: string | undefined;

  /**
   * The version id the encryption context names. It differs from the version's
   * own id only where the value was copied from another version.
   */
  readonly encryptedVersionId: string;
}

interface SimSecretsManagerSecretVersionProperties {
  readonly versionId: string;
  readonly content?: SimSecretsManagerVersionContent | undefined;
  readonly createdDate: Date;
}

/**
 * One stored version of a simulated secret.
 *
 * A version's value never changes once written: real Secrets Manager creates a
 * new version for every write and moves staging labels between them, which is
 * what makes AWSPREVIOUS able to hold the value that was current before.
 *
 * A rotation creates its AWSPENDING version before the rotation function has
 * produced a value. That version has no content until the function writes one.
 */
export class SimSecretsManagerSecretVersion {
  public readonly versionId: string;

  public readonly createdDate: Date;

  /**
   * The day this version's value was last read.
   */
  public lastAccessedDate: Date | undefined;

  private written: SimSecretsManagerVersionContent | undefined;

  private readonly labels = new Set<string>();

  constructor(properties: SimSecretsManagerSecretVersionProperties) {
    this.versionId = properties.versionId;
    this.written = properties.content;
    this.createdDate = properties.createdDate;
  }

  /**
   * The version's value and its encryption details, once it has a value.
   */
  get content(): SimSecretsManagerVersionContent | undefined {
    return this.written;
  }

  /**
   * The version's value, as it is stored: encrypted under a data key of the
   * secret's KMS key. Reading it back is a KMS call.
   */
  get value(): SimSecretsManagerEncryptedValue | undefined {
    return this.written?.value;
  }

  /**
   * Give a version created by a rotation its value.
   */
  setContent(content: SimSecretsManagerVersionContent): void {
    this.written = content;
  }

  /**
   * The staging labels currently attached to this version.
   */
  get stages(): readonly string[] {
    return this.labels.values().toArray();
  }

  /**
   * Whether this version carries any staging label at all.
   *
   * A version that carries none is deprecated on real AWS: it is no longer
   * reported by DescribeSecret, and nothing can reach it by label.
   */
  get isLabelled(): boolean {
    return this.labels.size > 0;
  }

  /**
   * Whether a staging label is attached to this version.
   */
  hasStage(label: string): boolean {
    return this.labels.has(label);
  }

  /**
   * Attach a staging label to this version.
   */
  addStage(label: string): void {
    this.labels.add(label);
  }

  /**
   * Detach a staging label from this version.
   */
  removeStage(label: string): void {
    this.labels.delete(label);
  }
}
