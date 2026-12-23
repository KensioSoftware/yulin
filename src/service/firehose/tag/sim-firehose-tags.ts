import { SimAwsResourceTags } from "../../aws/tag/sim-aws-resource-tags.js";
import type { SimIamInterServiceAuthZ } from "../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimIamResourceTagAuthZ } from "../../iam/tag/sim-iam-resource-tag-auth-z.js";
import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseLimitExceededException,
} from "../error/sim-firehose.error.js";
import type { SimFirehoseDeliveryStreamStore } from "../stream/sim-firehose-delivery-stream-store.js";

/**
 * The most tags a delivery stream holds.
 */
const greatestTags = 50;

/**
 * An empty set of tags, held to the rules Firehose has for them.
 */
export function simFirehoseTags(): SimAwsResourceTags {
  return new SimAwsResourceTags({
    greatest: greatestTags,
    characters: /^[\p{L}\p{Z}\p{N}_.:\/=+\-@%]*$/v,
    invalid: (message) => new SimFirehoseInvalidArgumentException(message),
    tooMany: (message) => new SimFirehoseLimitExceededException(message),
  });
}

/**
 * IAM authorization that gives a policy the tags of the delivery stream a
 * request acts on, as `aws:ResourceTag/<key>`.
 */
export function simFirehoseTagConditionIam(
  iam: SimIamInterServiceAuthZ,
  deliveryStreams: SimFirehoseDeliveryStreamStore,
): SimIamInterServiceAuthZ {
  return new SimIamResourceTagAuthZ(iam, (resource) =>
    deliveryStreams.all
      .find((deliveryStream) => deliveryStream.arn === resource)
      ?.tags.record(),
  );
}
