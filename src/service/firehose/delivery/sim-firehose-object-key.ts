import { randomUUID } from "node:crypto";

/**
 * What one delivered Object's key is built from.
 */
export interface SimFirehoseObjectKeyParts {
  /** The destination's prefix with its expressions and date path written. */
  readonly prefix: string;
  readonly deliveryStreamName: string;
  readonly versionId: string;

  /** The delivery time in the destination's zone, held in the UTC fields. */
  readonly deliveredAt: Date;

  /** The extension on the end, such as `.gz`. */
  readonly suffix: string;
}

/**
 * The key Firehose writes one buffer under.
 *
 * Real Firehose puts the delivery stream name, its version, the delivery time
 * and a random string after the evaluated prefix.
 */
export function simFirehoseObjectKey(parts: SimFirehoseObjectKeyParts): string {
  const { prefix, deliveryStreamName, versionId, deliveredAt, suffix } = parts;
  const stamp = deliveredAt
    .toISOString()
    .slice(0, 19)
    .replaceAll(/[T:]/gv, "-");

  return `${prefix}${deliveryStreamName}-${versionId}-${stamp}-${randomUUID()}${suffix}`;
}
