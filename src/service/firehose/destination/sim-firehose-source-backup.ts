import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import type {
  SimFirehosePlainS3DestinationInput,
  SimFirehoseS3DestinationInput,
} from "./sim-firehose-s3-destination.types.js";

/**
 * The destination a source backup writes to, when the mode switches it on.
 */
export function simFirehoseSourceBackup(
  input: SimFirehoseS3DestinationInput,
): SimFirehosePlainS3DestinationInput | undefined {
  const { S3BackupMode = "Disabled", S3BackupConfiguration } = input;

  if (S3BackupMode === "Disabled") {
    return undefined;
  }

  if (S3BackupMode !== "Enabled" || S3BackupConfiguration === undefined) {
    throw new SimFirehoseInvalidArgumentException(
      "S3BackupMode is Disabled, or Enabled with an S3BackupConfiguration " +
        "naming where the source records go",
    );
  }

  return S3BackupConfiguration;
}
