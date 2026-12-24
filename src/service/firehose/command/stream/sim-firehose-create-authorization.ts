import { simIamTagOnCreate } from "../../../iam/tag/sim-iam-tag-on-create.js";
import type { SimFirehoseDeliveryStreamAccess } from "../sim-firehose-delivery-stream-access.js";
import type { SimFirehoseRequestOptions } from "../sim-firehose-request-options.js";
import type { SimFirehoseTag } from "./stream.command.js";

/**
 * Ensure a caller may create a delivery stream, and tag it where the request
 * carries tags.
 */
export function authorizeSimFirehoseCreation(
  access: SimFirehoseDeliveryStreamAccess,
  name: string,
  tags: readonly SimFirehoseTag[] | undefined,
  options: SimFirehoseRequestOptions | undefined,
): void {
  const { actions, conditions } = simIamTagOnCreate(
    "firehose:CreateDeliveryStream",
    "firehose:TagDeliveryStream",
    tags,
  );

  for (const action of actions) {
    access.authorizeName(action, name, {
      ...options,
      requestConditions: conditions,
    });
  }
}
