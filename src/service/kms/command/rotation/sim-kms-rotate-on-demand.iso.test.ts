import {
  CreateKeyCommand,
  DecryptCommand,
  EnableKeyRotationCommand,
  EncryptCommand,
  GetKeyRotationStatusCommand,
  ReEncryptCommand,
  RotateKeyOnDemandCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKmsConflictException,
  SimKmsLimitExceededException,
} from "../../error/sim-kms.error.js";

describe("KMS RotateKeyOnDemandCommand", () => {
  async function newKeyId(simAws: SimAws): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it("rotates now and decrypts what the old material encrypted", async () => {
    // Given a value encrypted before a rotation.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    const secret = faker.internet.password();
    const { CiphertextBlob } = await simAws
      .kms()
      .encrypt(new EncryptCommand({ KeyId, Plaintext: Buffer.from(secret) }));

    // When the key is rotated twice.
    const rotate = new RotateKeyOnDemandCommand({ KeyId });
    const rotated = await simAws.kms().rotateKeyOnDemand(rotate);
    await simAws.kms().rotateKeyOnDemand(rotate);

    // Then the value still decrypts.
    assertIdentical(rotated.KeyId, KeyId);
    const { Plaintext } = await simAws
      .kms()
      .decrypt(new DecryptCommand({ CiphertextBlob }));
    assertNonNullable(Plaintext);
    assertIdentical(Buffer.from(Plaintext).toString(), secret);
  });

  it("moves an old ciphertext onto another rotated key", async () => {
    // Given a value encrypted under a key that has rotated since.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    const DestinationKeyId = await newKeyId(simAws);
    const secret = faker.internet.password();
    const { CiphertextBlob } = await simAws
      .kms()
      .encrypt(new EncryptCommand({ KeyId, Plaintext: Buffer.from(secret) }));
    await simAws
      .kms()
      .rotateKeyOnDemand(new RotateKeyOnDemandCommand({ KeyId }));

    // When it is re-encrypted under another key, which then rotates too.
    const moved = await simAws
      .kms()
      .reEncrypt(new ReEncryptCommand({ CiphertextBlob, DestinationKeyId }));
    await simAws
      .kms()
      .rotateKeyOnDemand(
        new RotateKeyOnDemandCommand({ KeyId: DestinationKeyId }),
      );

    // Then the moved ciphertext still decrypts.
    const { Plaintext } = await simAws
      .kms()
      .decrypt(new DecryptCommand({ CiphertextBlob: moved.CiphertextBlob }));
    assertNonNullable(Plaintext);
    assertIdentical(Buffer.from(Plaintext).toString(), secret);
  });

  it("leaves the automatic schedule as it was", async () => {
    // Given a key that rotates by itself.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    await simAws
      .kms()
      .enableKeyRotation(new EnableKeyRotationCommand({ KeyId }));
    const status = new GetKeyRotationStatusCommand({ KeyId });
    const before = await simAws.kms().getKeyRotationStatus(status);

    // When it is rotated on demand part way through its period.
    await simAws.clock().advanceBy({ days: 20 });
    await simAws
      .kms()
      .rotateKeyOnDemand(new RotateKeyOnDemandCommand({ KeyId }));

    // Then its next automatic rotation has not moved.
    const after = await simAws.kms().getKeyRotationStatus(status);
    assertIdentical(
      after.NextRotationDate?.getTime(),
      before.NextRotationDate?.getTime(),
    );
  });

  it("refuses the twenty-sixth rotation", async () => {
    // Given a key rotated on demand as often as KMS allows.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    const rotate = new RotateKeyOnDemandCommand({ KeyId });
    await Promise.all(
      Array.from(
        { length: 25 },
        async () => await simAws.kms().rotateKeyOnDemand(rotate),
      ),
    );

    // When it is rotated once more, then the limit is reported.
    const error = await assertThrowsErrorAsync(
      async () => await simAws.kms().rotateKeyOnDemand(rotate),
    );
    assertInstanceOf(error, SimKmsLimitExceededException);
  });

  it("refuses a rotation just ahead of an automatic one", async () => {
    // Given a key whose automatic rotation is ten minutes away.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const KeyId = await newKeyId(simAws);
    await simAws
      .kms()
      .enableKeyRotation(new EnableKeyRotationCommand({ KeyId }));
    await simAws.clock().advanceBy({ days: 364, hours: 23, minutes: 50 });

    // When it is rotated on demand, then KMS reports the conflict.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .kms()
          .rotateKeyOnDemand(new RotateKeyOnDemandCommand({ KeyId })),
    );
    assertInstanceOf(error, SimKmsConflictException);
  });
});
