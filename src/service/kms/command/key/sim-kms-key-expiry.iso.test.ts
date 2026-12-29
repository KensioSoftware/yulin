import {
  CancelKeyDeletionCommand,
  CreateAliasCommand,
  CreateKeyCommand,
  DecryptCommand,
  DescribeKeyCommand,
  EncryptCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimKmsNotFoundException } from "../../error/sim-kms.error.js";

describe("KMS key deletion", () => {
  async function newKeyId(simAws: SimAws): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  async function scheduleDeletion(
    simAws: SimAws,
    KeyId: string,
    PendingWindowInDays: number,
  ): Promise<void> {
    await simAws
      .kms()
      .scheduleKeyDeletion(
        new ScheduleKeyDeletionCommand({ KeyId, PendingWindowInDays }),
      );
  }

  it("takes the key and its aliases once the window runs out", async () => {
    // Given a key with an alias and a ciphertext, scheduled for deletion.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const KeyId = await newKeyId(simAws);
    const AliasName = `alias/${faker.string.uuid()}`;
    await simAws
      .kms()
      .createAlias(new CreateAliasCommand({ AliasName, TargetKeyId: KeyId }));
    const Plaintext = Buffer.from(faker.internet.password());
    const { CiphertextBlob } = await simAws
      .kms()
      .encrypt(new EncryptCommand({ KeyId, Plaintext }));
    const days = faker.number.int({ min: 7, max: 30 });
    await scheduleDeletion(simAws, KeyId, days);

    // When the window is a minute from ending, then the key is still there.
    await simAws.clock().advanceBy({ days: days - 1, hours: 23, minutes: 59 });
    assertIdentical(
      simAws.kms().findKey(AliasName)?.keyState,
      "PendingDeletion",
    );

    // When it ends.
    await simAws.clock().advanceBy({ minutes: 1 });

    // Then the key and the alias are gone, and the ciphertext with them.
    assertUndefined(simAws.kms().findAlias(AliasName));
    const describing = await assertThrowsErrorAsync(
      async () =>
        await simAws.kms().describeKey(new DescribeKeyCommand({ KeyId })),
    );
    assertInstanceOf(describing, SimKmsNotFoundException);
    await assertThrowsErrorAsync(
      async () =>
        await simAws.kms().decrypt(new DecryptCommand({ CiphertextBlob })),
    );
  });

  it("keeps a key whose deletion was cancelled", async () => {
    // Given a key whose deletion was scheduled and then cancelled.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    await scheduleDeletion(simAws, KeyId, 7);
    await simAws
      .kms()
      .cancelKeyDeletion(new CancelKeyDeletionCommand({ KeyId }));

    // When the window it had would have ended.
    await simAws.clock().advanceBy({ days: 8 });

    // Then the key is disabled, and still there.
    assertIdentical(simAws.kms().findKey(KeyId)?.keyState, "Disabled");
  });

  it("goes by the last window a key was given", async () => {
    // Given a key scheduled for deletion, reprieved, and scheduled again for
    // later.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    await scheduleDeletion(simAws, KeyId, 7);
    await simAws
      .kms()
      .cancelKeyDeletion(new CancelKeyDeletionCommand({ KeyId }));
    await scheduleDeletion(simAws, KeyId, 20);

    // When the first window would have ended, then the key is still pending.
    await simAws.clock().advanceBy({ days: 8 });
    assertIdentical(simAws.kms().findKey(KeyId)?.keyState, "PendingDeletion");

    // When the second one ends, then the key is gone.
    await simAws.clock().advanceBy({ days: 13 });
    assertUndefined(simAws.kms().findKey(KeyId));
  });
});
