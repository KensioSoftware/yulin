import {
  CreateKeyCommand,
  DisableKeyCommand,
  EnableKeyRotationCommand,
  GetKeyRotationStatusCommand,
  ListKeyRotationsCommand,
  RotateKeyOnDemandCommand,
  ScheduleKeyDeletionCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  SimKmsAccessDeniedException,
  SimKmsDisabledException,
  SimKmsInvalidStateException,
  SimKmsNotFoundException,
  SimKmsUnsupportedOperationException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimKms } from "../../sim-kms.js";

describe("KMS key rotation refusals", () => {
  async function newKeyId(simKms: SimKms): Promise<string> {
    const created = await simKms.createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it.each([89, 2561, 100.5])(
    "refuses a rotation period of %d days",
    async (RotationPeriodInDays) => {
      // Given a key.
      const simKms = new SimKms();
      const KeyId = await newKeyId(simKms);

      // When it is asked to rotate on a period KMS does not take.
      const error = await assertThrowsErrorAsync(
        async () =>
          await simKms.enableKeyRotation(
            new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays }),
          ),
      );

      // Then the request is not valid.
      assertInstanceOf(error, SimKmsValidationException);
    },
  );

  it.each([
    { KeySpec: "ECC_NIST_P256", KeyUsage: "SIGN_VERIFY" },
    { KeySpec: "HMAC_256", KeyUsage: "GENERATE_VERIFY_MAC" },
  ] as const)("refuses to rotate a $KeySpec key", async (input) => {
    // Given a key KMS never rotates.
    const simKms = new SimKms();
    const created = await simKms.createKey(new CreateKeyCommand(input));
    const KeyId = created.KeyMetadata?.KeyId;

    // When it is rotated or asked about its rotation.
    const errors = await Promise.all([
      assertThrowsErrorAsync(
        async () =>
          await simKms.enableKeyRotation(
            new EnableKeyRotationCommand({ KeyId }),
          ),
      ),
      assertThrowsErrorAsync(
        async () =>
          await simKms.getKeyRotationStatus(
            new GetKeyRotationStatusCommand({ KeyId }),
          ),
      ),
    ]);

    // Then the operation is not one it supports.
    for (const error of errors) {
      assertInstanceOf(error, SimKmsUnsupportedOperationException);
    }
  });

  it("refuses to rotate an AWS managed key on demand", async () => {
    // Given an AWS managed key, and a caller its policy would let through.
    const simKms = new SimKms();
    const key = simKms.findKey("alias/aws/ssm");
    assertNonNullable(key);
    key.policy.replaceWith({
      Version: "2012-10-17",
      Statement: [
        { Effect: "Allow", Principal: "*", Action: "kms:*", Resource: "*" },
      ],
    });

    // When it is rotated, then AWS keeps that to itself.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.rotateKeyOnDemand(
          new RotateKeyOnDemandCommand({ KeyId: key.keyId }),
        ),
    );
    assertInstanceOf(error, SimKmsUnsupportedOperationException);
  });

  it("refuses to rotate a key that is disabled or pending deletion", async () => {
    // Given a disabled key and one on its way out.
    const simKms = new SimKms();
    const disabled = await newKeyId(simKms);
    const pending = await newKeyId(simKms);
    await simKms.disableKey(new DisableKeyCommand({ KeyId: disabled }));
    await simKms.scheduleKeyDeletion(
      new ScheduleKeyDeletionCommand({ KeyId: pending }),
    );
    const refusal = async (KeyId: string): Promise<Error> =>
      await assertThrowsErrorAsync(
        async () =>
          await simKms.rotateKeyOnDemand(
            new RotateKeyOnDemandCommand({ KeyId }),
          ),
      );

    // When each is rotated, then each fails the way its state does.
    assertInstanceOf(await refusal(disabled), SimKmsDisabledException);
    assertInstanceOf(await refusal(pending), SimKmsInvalidStateException);
  });

  it("refuses an alias where a key ID belongs", async () => {
    // Given a key with an alias.
    const simKms = new SimKms();
    const AliasName = `alias/${faker.string.uuid()}`;
    const TargetKeyId = await newKeyId(simKms);
    await simKms.createAlias({ input: { AliasName, TargetKeyId } });

    // When its rotation is asked for by the alias, then no key is found.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.getKeyRotationStatus(
          new GetKeyRotationStatusCommand({ KeyId: AliasName }),
        ),
    );
    assertInstanceOf(error, SimKmsNotFoundException);
  });

  it("refuses a caller without permission to list rotations", async () => {
    // Given a key, and a user no policy allows anything.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws.kms());
    const username = faker.internet.username();
    const user = await simAws
      .iam()
      .createUser({ input: { UserName: username } });

    // When the user lists its rotations, then access is denied.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .kms()
          .listKeyRotations(new ListKeyRotationsCommand({ KeyId }), {
            caller: { kind: "arn", arn: user.User.Arn },
          }),
    );
    assertInstanceOf(error, SimKmsAccessDeniedException);
  });

  it("refuses material it does not know how to list", async () => {
    // Given a key.
    const simKms = new SimKms();
    const KeyId = await newKeyId(simKms);

    // When its rotations are listed with a value KMS does not take.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.listKeyRotations({
          input: { KeyId, IncludeKeyMaterial: faker.word.noun() },
        }),
    );

    // Then the request is not valid.
    assertInstanceOf(error, SimKmsValidationException);
  });

  it.each([
    [90, "rejected"],
    [181, "fulfilled"],
    [undefined, "fulfilled"],
  ])(
    "supplies a period of %s days to a policy denying 180 or fewer",
    async (RotationPeriodInDays, status) => {
      // Given a key whose policy refuses to rotate it that often.
      const simKms = new SimAws().kms();
      const statement = { Principal: "*", Resource: "*" };
      const created = await simKms.createKey(
        new CreateKeyCommand({
          Policy: JSON.stringify({
            Version: "2012-10-17",
            Statement: [
              { ...statement, Effect: "Allow", Action: "kms:*" },
              {
                ...statement,
                Effect: "Deny",
                Action: "kms:EnableKeyRotation",
                Condition: {
                  NumericLessThanEquals: { "kms:RotationPeriodInDays": "180" },
                },
              },
            ],
          }),
        }),
      );
      const KeyId = created.KeyMetadata?.KeyId;

      // When rotation is enabled with that period.
      const [result] = await Promise.allSettled([
        simKms.enableKeyRotation(
          new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays }),
        ),
      ]);

      // Then the period decides, and leaving it out counts as 365.
      assertIdentical(result.status, status);
    },
  );
});
