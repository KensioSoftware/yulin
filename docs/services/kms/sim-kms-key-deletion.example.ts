/**
 * Watching a scheduled key deletion complete.
 */

import {
  CreateKeyCommand,
  DescribeKeyCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsNotFoundException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));
const KeyId = created.KeyMetadata?.KeyId;

await kms.scheduleKeyDeletion(
  new ScheduleKeyDeletionCommand({ KeyId, PendingWindowInDays: 7 }),
);

const pending = await kms.describeKey(new DescribeKeyCommand({ KeyId }));
console.log(pending.KeyMetadata?.KeyState); // "PendingDeletion"

await simAws.clock().advanceBy({ days: 7 });

try {
  await kms.describeKey(new DescribeKeyCommand({ KeyId }));
} catch (error) {
  console.log(error instanceof SimKmsNotFoundException); // true
}
