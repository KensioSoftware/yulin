import { SimCloudFrontPreconditionFailed } from "../error/sim-cf-key-value-store.error.js";
import { SimCloudFrontInvalidIfMatchVersion } from "../error/sim-cf-write-refusal.error.js";

/**
 * Refuse a write that does not carry the current ETag of what it writes over.
 *
 * CloudFront tells a missing ETag from a stale one. The first is
 * `InvalidIfMatchVersion` and the second is `PreconditionFailed`.
 */
export function assertSimCfIfMatch(
  resource: string,
  ifMatch: string | undefined,
  currentETag: string,
): void {
  if (ifMatch === undefined || ifMatch === "") {
    throw new SimCloudFrontInvalidIfMatchVersion(
      `The If-Match version is missing or not valid for ${resource}. Read its ` +
        `ETag and send it as IfMatch.`,
    );
  }

  if (ifMatch !== currentETag) {
    throw new SimCloudFrontPreconditionFailed(
      `IfMatch ${ifMatch} is not the current ETag of ${resource}, which has ` +
        `changed since it was read`,
    );
  }
}
