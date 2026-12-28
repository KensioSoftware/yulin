import { simIamTagOnCreate } from "../../../iam/tag/sim-iam-tag-on-create.js";
import type { SimKinesisRequestOptions } from "../sim-kinesis-request-options.js";
import type { SimKinesisStreamAccess } from "../sim-kinesis-stream-access.js";
import type { SimCreateStreamCommandInput } from "./stream.command.js";

/**
 * Ensure the caller may create a stream, and tag it where the request carries
 * at least one tag.
 *
 * Tagging on create takes `kinesis:AddTagsToStream`. The Kinesis developer
 * guide says so, and says `kinesis:TagResource` does not count. Both actions
 * see the tags as `aws:RequestTag/<key>` and `aws:TagKeys`.
 */
export function simKinesisAuthorizeCreateStream(
  access: SimKinesisStreamAccess,
  name: string,
  input: SimCreateStreamCommandInput,
  options: SimKinesisRequestOptions | undefined,
): void {
  const { actions, conditions } = simIamTagOnCreate(
    "kinesis:CreateStream",
    "kinesis:AddTagsToStream",
    Object.entries(input.Tags ?? {}).map(([Key, Value]) => ({ Key, Value })),
  );

  for (const action of actions) {
    access.authorizeName(action, name, options, conditions);
  }
}
