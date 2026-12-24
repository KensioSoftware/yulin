import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { SimS3Error } from "../../error/sim-s3.error.js";
import type { DeleteObjectAttempt } from "./delete-object-attempt.js";
import type {
  SimDeleteObjectsCommandOutput,
  SimS3DeletedObject,
  SimS3DeleteObjectsError,
} from "./delete-objects.command.js";

/**
 * What a DeleteObjects request did to each key it named.
 *
 * A batch deletion is not all or nothing in real S3: a key it cannot remove is
 * reported in the response while the rest are still deleted, so the failures
 * are collected here rather than raised.
 */
export class DeleteObjectsOutcome {
  private readonly deleted: SimS3DeletedObject[] = [];
  private readonly errors: SimS3DeleteObjectsError[] = [];

  constructor(attempts: readonly DeleteObjectAttempt[]) {
    for (const attempt of attempts) {
      this.record(attempt);
    }
  }

  /**
   * Build the DeleteObjects response.
   *
   * A quiet request asks for the failures alone, and real S3 leaves an empty
   * list out of the response rather than sending it empty.
   */
  toOutput(quiet: boolean): SimDeleteObjectsCommandOutput {
    return {
      ...(!quiet && this.deleted.length > 0 && { Deleted: this.deleted }),
      ...(this.errors.length > 0 && { Errors: this.errors }),
      $metadata: {},
    };
  }

  /**
   * Sort one attempt into the deletions or the failures.
   */
  private record(attempt: DeleteObjectAttempt): void {
    const { object, output } = attempt;
    const named = {
      Key: object.key,
      ...(object.versionId !== undefined && { VersionId: object.versionId }),
    };

    if (output === undefined) {
      this.errors.push({ ...named, ...failure(attempt.error) });
      return;
    }

    this.deleted.push({
      ...named,
      // The marker a delete wrote, or the marker it was asked to remove. Both
      // are reported under the same two fields.
      ...(output.DeleteMarker === true && {
        DeleteMarker: true,
        DeleteMarkerVersionId: output.VersionId,
      }),
    });
  }
}

/**
 * Report why an Object was not removed.
 *
 * Only failures S3 itself has a code for are reported. Anything the simulator
 * does not recognise is re-raised, and a bug in the simulation cannot arrive as
 * a per-key AWS error the test then asserts on.
 */
function failure(error: unknown): {
  readonly Code: string;
  readonly Message: string;
} {
  if (error instanceof SimIamAccessDenied) {
    return { Code: "AccessDenied", Message: error.message };
  }

  if (error instanceof SimS3Error) {
    return { Code: error.name, Message: error.message };
  }

  throw error;
}
