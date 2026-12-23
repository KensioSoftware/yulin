import type { SimFirehoseS3DestinationInput } from "../../destination/sim-firehose-s3-destination.types.js";
import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseUnsimulatedDestination,
} from "../../error/sim-firehose.error.js";
import type {
  SimFirehoseS3DestinationUpdate,
  SimUpdateDestinationCommandInput,
} from "./destination.command.js";

const updateSuffix = "DestinationUpdate";

const simulatedUpdates = new Set([
  "ExtendedS3DestinationUpdate",
  "S3DestinationUpdate",
]);

/**
 * The S3 update a request carries, refusing one for another destination.
 */
export function requireSimFirehoseS3Update(
  input: SimUpdateDestinationCommandInput,
): SimFirehoseS3DestinationUpdate {
  const unsimulated = Object.entries(input).find(
    ([field, value]) =>
      value !== undefined &&
      field.endsWith(updateSuffix) &&
      !simulatedUpdates.has(field),
  );

  if (unsimulated !== undefined) {
    throw new SimFirehoseUnsimulatedDestination(unsimulated[0]);
  }

  const [update, ...others] = [
    input.ExtendedS3DestinationUpdate,
    input.S3DestinationUpdate,
  ].filter((candidate) => candidate !== undefined);

  if (update === undefined || others.length > 0) {
    throw new SimFirehoseInvalidArgumentException(
      "UpdateDestination has to carry one destination update",
    );
  }

  return update;
}

/**
 * A destination's configuration with an update written over it.
 *
 * Firehose fixes dynamic partitioning when a delivery stream is created, and
 * will not switch a source backup off.
 */
export function mergedSimFirehoseDestination(
  current: SimFirehoseS3DestinationInput,
  { S3BackupUpdate, ...update }: SimFirehoseS3DestinationUpdate,
): SimFirehoseS3DestinationInput {
  const next: SimFirehoseS3DestinationInput = {
    ...current,
    ...definedFieldsOf(update),
    S3BackupConfiguration: S3BackupUpdate
      ? { ...current.S3BackupConfiguration, ...definedFieldsOf(S3BackupUpdate) }
      : current.S3BackupConfiguration,
  };

  if (isPartitioned(next) !== isPartitioned(current)) {
    throw new SimFirehoseInvalidArgumentException(
      "Dynamic partitioning is chosen when a delivery stream is created, and " +
        "cannot be switched on or off afterwards",
    );
  }

  if (current.S3BackupMode === "Enabled" && next.S3BackupMode !== "Enabled") {
    throw new SimFirehoseInvalidArgumentException(
      "S3BackupMode cannot be switched off once it is Enabled",
    );
  }

  return next;
}

function isPartitioned(input: SimFirehoseS3DestinationInput): boolean {
  return input.DynamicPartitioningConfiguration?.Enabled === true;
}

/**
 * The fields of an update that say something. A field present and undefined
 * leaves the destination as it is.
 */
function definedFieldsOf<T extends object>(update: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(update).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}
