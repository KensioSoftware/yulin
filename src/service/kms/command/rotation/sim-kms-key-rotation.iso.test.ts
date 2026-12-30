import {
  CancelKeyDeletionCommand,
  CreateKeyCommand,
  DecryptCommand,
  DescribeKeyCommand,
  DisableKeyCommand,
  DisableKeyRotationCommand,
  EnableKeyCommand,
  EnableKeyRotationCommand,
  EncryptCommand,
  GetKeyRotationStatusCommand,
  ListKeyRotationsCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertFalse,
  assertIdentical,
  assertNonNullable,
  assertNotEqual,
  assertObjectEquals,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";

const day = 24 * 60 * 60 * 1000;

describe("KMS automatic key rotation", () => {
  async function rotatingKeyId(
    simAws: SimAws,
    RotationPeriodInDays?: number,
  ): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);
    const { KeyId } = created.KeyMetadata;
    await simAws
      .kms()
      .enableKeyRotation(
        new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays }),
      );

    return KeyId;
  }

  async function rotationDates(
    simAws: SimAws,
    KeyId: string,
  ): Promise<(number | undefined)[]> {
    const { Rotations } = await simAws
      .kms()
      .listKeyRotations(new ListKeyRotationsCommand({ KeyId }));

    return Rotations.map(({ RotationDate }) => RotationDate?.getTime());
  }

  it("reports no rotation until it is enabled", async () => {
    // Given a key nobody has asked to rotate.
    const simAws = new SimAws();
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    const KeyId = created.KeyMetadata?.KeyId;

    // When its status is read.
    const status = await simAws
      .kms()
      .getKeyRotationStatus(new GetKeyRotationStatusCommand({ KeyId }));

    // Then rotation is off, and there is no date to give.
    assertFalse(status.KeyRotationEnabled);
    assertUndefined(status.NextRotationDate);
    assertIdentical(status.KeyId, KeyId);
  });

  it("rotates every period and goes on decrypting old ciphertexts", async () => {
    // Given a rotating key, and a value encrypted before it rotates.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const RotationPeriodInDays = faker.number.int({ min: 90, max: 200 });
    const KeyId = await rotatingKeyId(simAws, RotationPeriodInDays);
    const enabled = simAws.clock().now().getTime();
    const secret = faker.internet.password();
    const Plaintext = Buffer.from(secret);
    const { CiphertextBlob } = await simAws
      .kms()
      .encrypt(new EncryptCommand({ KeyId, Plaintext }));
    const before = await simAws
      .kms()
      .describeKey(new DescribeKeyCommand({ KeyId }));

    // When two periods pass.
    await simAws.clock().advanceBy({ days: RotationPeriodInDays * 2 });

    // Then it has rotated at the end of each, and the third is planned.
    const period = RotationPeriodInDays * day;
    assertArrayEquals(await rotationDates(simAws, KeyId), [
      enabled + period,
      enabled + 2 * period,
    ]);
    const status = await simAws
      .kms()
      .getKeyRotationStatus(new GetKeyRotationStatusCommand({ KeyId }));
    assertIdentical(status.NextRotationDate?.getTime(), enabled + 3 * period);
    assertIdentical(status.RotationPeriodInDays, RotationPeriodInDays);

    // And the key holds other material, while the old ciphertext still opens.
    const after = await simAws
      .kms()
      .describeKey(new DescribeKeyCommand({ KeyId }));
    assertNotEqual(
      after.KeyMetadata?.CurrentKeyMaterialId,
      before.KeyMetadata?.CurrentKeyMaterialId,
    );
    const decrypted = await simAws
      .kms()
      .decrypt(new DecryptCommand({ CiphertextBlob }));
    assertNonNullable(decrypted.Plaintext);
    assertIdentical(Buffer.from(decrypted.Plaintext).toString(), secret);
  });

  it("stops rotating once rotation is disabled", async () => {
    // Given a rotating key whose rotation is turned off again.
    const simAws = new SimAws();
    const KeyId = await rotatingKeyId(simAws);
    await simAws
      .kms()
      .disableKeyRotation(new DisableKeyRotationCommand({ KeyId }));

    // When a period passes.
    await simAws.clock().advanceBy({ days: 366 });

    // Then nothing rotated.
    assertArrayEmpty(await rotationDates(simAws, KeyId));
  });

  it("follows the period it was last given", async () => {
    // Given a key rotating yearly that is moved to every 90 days.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const KeyId = await rotatingKeyId(simAws);
    await simAws
      .kms()
      .enableKeyRotation(
        new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays: 90 }),
      );
    const enabled = simAws.clock().now().getTime();

    // When a year passes.
    await simAws.clock().advanceBy({ days: 365 });

    // Then it rotated every 90 days, and the yearly rotation never came.
    assertArrayEquals(
      await rotationDates(simAws, KeyId),
      [90, 180, 270, 360].map((days) => enabled + days * day),
    );
  });

  it("makes up a rotation a disabled key missed once it is enabled", async () => {
    // Given a rotating key that is disabled when its rotation comes round.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const KeyId = await rotatingKeyId(simAws, 90);
    await simAws.kms().disableKey(new DisableKeyCommand({ KeyId }));
    await simAws.clock().advanceBy({ days: 100 });
    assertArrayEmpty(await rotationDates(simAws, KeyId));

    // When it is enabled again.
    await simAws.kms().enableKey(new EnableKeyCommand({ KeyId }));

    // Then it rotates there and then, and its next period counts from there.
    const now = simAws.clock().now().getTime();
    assertArrayEquals(await rotationDates(simAws, KeyId), [now]);
    await simAws.clock().advanceBy({ days: 90 });
    assertArrayEquals(await rotationDates(simAws, KeyId), [
      now,
      now + 90 * day,
    ]);
  });

  it("keeps the schedule of a key enabled before its rotation is due", async () => {
    // Given a rotating key that was disabled for part of its period.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const KeyId = await rotatingKeyId(simAws, 90);
    const enabled = simAws.clock().now().getTime();
    await simAws.kms().disableKey(new DisableKeyCommand({ KeyId }));
    await simAws.clock().advanceBy({ days: 30 });
    await simAws.kms().enableKey(new EnableKeyCommand({ KeyId }));

    // When the period ends, then it rotates on its original date.
    await simAws.clock().advanceBy({ days: 60 });
    assertArrayEquals(await rotationDates(simAws, KeyId), [enabled + 90 * day]);
  });

  it("reports false while deletion is pending, and true once cancelled", async () => {
    // Given a rotating key scheduled for deletion.
    const simAws = new SimAws();
    const KeyId = await rotatingKeyId(simAws);
    const status = async (): Promise<boolean> => {
      const { KeyRotationEnabled } = await simAws
        .kms()
        .getKeyRotationStatus(new GetKeyRotationStatusCommand({ KeyId }));

      return KeyRotationEnabled;
    };
    await simAws
      .kms()
      .scheduleKeyDeletion(new ScheduleKeyDeletionCommand({ KeyId }));

    // When its status is read, then it is off.
    assertFalse(await status());

    // When the deletion is cancelled, then it is back on.
    await simAws
      .kms()
      .cancelKeyDeletion(new CancelKeyDeletionCommand({ KeyId }));
    assertTrue(await status());
  });

  it("rotates an AWS managed key every year", async () => {
    // Given an AWS managed key, which comes to exist on first use.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const key = simAws.kms().findKey("alias/aws/ssm");
    assertNonNullable(key);
    const created = simAws.clock().now().getTime();

    // When a year passes.
    await simAws.clock().advanceBy({ days: 365 });

    // Then it has rotated without anyone asking.
    const rotated = key.rotation.versions().at(-1)?.rotation;
    assertObjectEquals(rotated, {
      date: new Date(created + 365 * day),
      type: "AUTOMATIC",
    });
  });
});
