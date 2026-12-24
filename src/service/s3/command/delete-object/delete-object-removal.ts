import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import type { SimS3ObjectNotifier } from "../../notification/sim-s3-object-notifier.js";
import { simS3HoldLookup } from "../object/sim-s3-held-lookup.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";
import { DeleteObjectAuthorizer } from "./delete-object-authorizer.js";
import { simS3RequireDeletePrecondition } from "./delete-object-precondition.js";
import { DeleteObjectVersionRemoval } from "./delete-object-version-removal.js";
import type { SimDeleteObjectCommandOutput } from "./delete-object.command.js";
import { simS3NotifyDeleted } from "./sim-s3-notify-deleted.js";

interface DeleteObjectRemovalProperties {
  readonly iam: SimIamInterServiceAuthZ;
  readonly notifications: SimS3ObjectNotifier;
}

/**
 * One key a request asks to delete, or one version of it.
 */
export interface SimS3ObjectRemoval {
  readonly bucket: SimS3Bucket;
  readonly key: string;
  readonly versionId: string | undefined;
  /** The ETag the current Object has to carry, or `*` for any Object. */
  readonly ifMatch: string | undefined;
  readonly bypassGovernance: boolean | undefined;
  readonly options: SimS3RequestOptions | undefined;
}

/**
 * Authorizes and removes one key.
 *
 * DeleteObject removes one of these and DeleteObjects removes up to a
 * thousand. Each key is authorized on its own and raises its own event
 * notification.
 *
 * A version id asks for that one version and removes it for good. A request
 * without one asks for the current version, and a versioned Bucket writes a
 * delete marker over it. Object Lock holds a named version and never the
 * marker, since a marker hides an Object without losing it.
 */
export class DeleteObjectRemoval {
  private readonly authorizer: DeleteObjectAuthorizer;
  private readonly notifications: SimS3ObjectNotifier;
  private readonly versionRemoval: DeleteObjectVersionRemoval;

  constructor(properties: DeleteObjectRemovalProperties) {
    this.authorizer = new DeleteObjectAuthorizer({ iam: properties.iam });
    this.notifications = properties.notifications;
    this.versionRemoval = new DeleteObjectVersionRemoval(properties);
  }

  /**
   * Remove the key, reporting what that did to the Bucket.
   */
  async remove(
    removal: SimS3ObjectRemoval,
  ): Promise<SimDeleteObjectCommandOutput> {
    const { bucket, key, versionId, ifMatch } = removal;

    // The write queue of the key keeps another write from landing between the
    // lookup, the decisions made on it and the delete they allowed.
    return await bucket.writeKey(key, async () => {
      const lookup = await simS3HoldLookup(async () =>
        ifMatch === undefined ? undefined : await bucket.getObject(key),
      );
      const caller = this.authorizer.authorize(removal, lookup.found);
      simS3RequireDeletePrecondition(bucket, key, ifMatch, lookup.reveal());

      if (versionId !== undefined) {
        return await this.versionRemoval.remove({
          ...removal,
          versionId,
          caller,
        });
      }

      const deletion = await bucket.deleteObject(key);
      const notifications = this.notifications;

      simS3NotifyDeleted({ notifications, bucket, key, caller, deletion });

      return { ...deletion.reported, $metadata: {} };
    });
  }
}
