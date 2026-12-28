import {
  CreateAliasCommand,
  CreateKeyCommand,
  type CreateKeyCommandInput,
  ScheduleKeyDeletionCommand,
  UpdateAliasCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKmsAccessDeniedException,
  SimKmsInvalidStateException,
  SimKmsNotFoundException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";
import { SimKms } from "../../sim-kms.js";

describe("KMS UpdateAliasCommand", () => {
  async function newKeyId(
    simKms: SimKms,
    input: CreateKeyCommandInput = {},
  ): Promise<string> {
    const created = await simKms.createKey(new CreateKeyCommand(input));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  async function newAliasName(
    simKms: SimKms,
    TargetKeyId: string,
  ): Promise<string> {
    const AliasName = `alias/${faker.string.uuid()}`;
    await simKms.createAlias(
      new CreateAliasCommand({ AliasName, TargetKeyId }),
    );

    return AliasName;
  }

  it("points the alias at another key", async () => {
    // Given an alias of one key, and another key of the same type.
    const simKms = new SimKms();
    const AliasName = await newAliasName(simKms, await newKeyId(simKms));
    const TargetKeyId = await newKeyId(simKms);

    // When the alias is updated.
    await simKms.updateAlias(
      new UpdateAliasCommand({ AliasName, TargetKeyId }),
    );

    // Then a request naming the alias reaches the other key.
    assertIdentical(simKms.findKey(AliasName)?.keyId, TargetKeyId);
  });

  it("refuses a key of another type", async () => {
    // Given an alias of a symmetric key, and a signing key.
    const simKms = new SimKms();
    const keyId = await newKeyId(simKms);
    const AliasName = await newAliasName(simKms, keyId);
    const TargetKeyId = await newKeyId(simKms, {
      KeySpec: "ECC_NIST_P256",
      KeyUsage: "SIGN_VERIFY",
    });

    // When the alias is moved to the signing key.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.updateAlias(
          new UpdateAliasCommand({ AliasName, TargetKeyId }),
        ),
    );

    // Then it stays where it was.
    assertInstanceOf(error, SimKmsInvalidStateException);
    assertIdentical(simKms.findKey(AliasName)?.keyId, keyId);
  });

  it("refuses a key pending deletion, for a new alias or an old one", async () => {
    // Given a key on its way out, and an alias of another key.
    const simKms = new SimKms();
    const AliasName = await newAliasName(simKms, await newKeyId(simKms));
    const TargetKeyId = await newKeyId(simKms);
    await simKms.scheduleKeyDeletion(
      new ScheduleKeyDeletionCommand({ KeyId: TargetKeyId }),
    );

    // When either kind of alias is pointed at it.
    const errors = await Promise.all([
      assertThrowsErrorAsync(
        async () =>
          await simKms.updateAlias(
            new UpdateAliasCommand({ AliasName, TargetKeyId }),
          ),
      ),
      assertThrowsErrorAsync(
        async () => await newAliasName(simKms, TargetKeyId),
      ),
    ]);

    // Then the key's state is what refuses it.
    for (const error of errors) {
      assertInstanceOf(error, SimKmsInvalidStateException);
    }
  });

  it("refuses an alias that does not exist, is reserved or is missing", async () => {
    // Given a key and no aliases.
    const simKms = new SimKms();
    const TargetKeyId = await newKeyId(simKms);
    const refusal = async (AliasName: string | undefined): Promise<Error> =>
      await assertThrowsErrorAsync(
        async () =>
          await simKms.updateAlias({ input: { AliasName, TargetKeyId } }),
      );

    // When an alias is updated, then each fails for its own reason.
    assertInstanceOf(
      await refusal(`alias/${faker.string.uuid()}`),
      SimKmsNotFoundException,
    );
    assertInstanceOf(await refusal("alias/aws/s3"), SimKmsValidationException);
    assertInstanceOf(await refusal(undefined), SimKmsValidationException);
  });

  it("needs permission on both keys", async () => {
    // Given a caller the policy of the target key alone lets in.
    const simKms = new SimAws().kms();
    const AliasName = await newAliasName(simKms, await newKeyId(simKms));
    const TargetKeyId = await newKeyId(simKms, {
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          { Effect: "Allow", Principal: "*", Action: "kms:*", Resource: "*" },
        ],
      }),
    });

    // When that caller moves the alias.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.updateAlias(
          new UpdateAliasCommand({ AliasName, TargetKeyId }),
          { caller: { kind: "anonymous" } },
        ),
    );

    // Then the key it points at now refuses.
    assertInstanceOf(error, SimKmsAccessDeniedException);
    assertIdentical(error.action, "kms:UpdateAlias");
  });
});
