import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Object } from "../../object/s3-object.js";
import { simS3AuthorizeAction } from "../authorize/sim-s3-authorize-action.js";
import { simS3StoredTagConditions } from "../authorize/sim-s3-tag-conditions.js";
import { simS3WriteConditions } from "../authorize/sim-s3-write-conditions.js";
import type { SimS3AuthorizedCopy } from "./copy-object-authorizer.js";
import type { SimCopyObjectCommandInput } from "./copy-object.command.js";

/** Whether a copy states its own tags in place of the source's. */
export function simS3CopyReplacesTags(
  input: SimCopyObjectCommandInput,
): boolean {
  return input.TaggingDirective === "REPLACE";
}

/**
 * Ensure the caller of a copy may carry the source's tags across.
 *
 * Real S3 asks for `s3:GetObjectTagging` on the source and
 * `s3:PutObjectTagging` on the destination where the source has tags. An
 * untagged source needs neither. The destination decision sees the headers the
 * copy stated, as the decision on the write does.
 */
export function simS3AuthorizeCopiedTags(
  iam: SimIamInterServiceAuthZ,
  copy: SimS3AuthorizedCopy,
  stored: SimS3Object,
): void {
  const { source, sourceKey, destination, key, input, options } = copy;

  if (simS3CopyReplacesTags(input) || stored.tags.isEmpty) {
    return;
  }

  simS3AuthorizeAction({
    iam,
    action: "s3:GetObjectTagging",
    resource: `${simS3BucketArn(source.bucketName)}/${sourceKey}`,
    bucket: source,
    options,
    conditions: simS3StoredTagConditions(stored.tags),
  });
  simS3AuthorizeAction({
    iam,
    action: "s3:PutObjectTagging",
    resource: `${simS3BucketArn(destination.bucketName)}/${key}`,
    bucket: destination,
    options,
    conditions: simS3WriteConditions(input, true),
  });
}
