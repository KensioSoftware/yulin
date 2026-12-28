import type { SimDeleteObjectCommandOutput } from "../delete-object/delete-object.command.js";
import type { SimS3NamedObject } from "./delete-objects-request.js";

/**
 * What one Object of a DeleteObjects request came to.
 *
 * A batch deletion carries on past an Object it could not remove, and the
 * failure travels with the Object it belongs to. One of `output` and `error`
 * is set.
 */
export interface DeleteObjectAttempt {
  readonly object: SimS3NamedObject;
  readonly output?: SimDeleteObjectCommandOutput;
  readonly error?: unknown;
}
