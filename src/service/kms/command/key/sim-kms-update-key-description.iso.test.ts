import {
  CreateKeyCommand,
  DescribeKeyCommand,
  ScheduleKeyDeletionCommand,
  UpdateKeyDescriptionCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  SimKmsInvalidStateException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";
import { SimKms } from "../../sim-kms.js";

describe("KMS UpdateKeyDescriptionCommand", () => {
  async function describedKeyId(simKms: SimKms): Promise<string | undefined> {
    const created = await simKms.createKey(
      new CreateKeyCommand({ Description: faker.lorem.sentence() }),
    );

    return created.KeyMetadata?.KeyId;
  }

  it("replaces the description DescribeKey reports", async () => {
    // Given a key with a description.
    const simKms = new SimKms();
    const KeyId = await describedKeyId(simKms);
    const Description = faker.lorem.sentence();

    // When the description is updated.
    await simKms.updateKeyDescription(
      new UpdateKeyDescriptionCommand({ KeyId, Description }),
    );

    // Then the key reports the new one.
    const { KeyMetadata } = await simKms.describeKey(
      new DescribeKeyCommand({ KeyId }),
    );
    assertIdentical(KeyMetadata?.Description, Description);
  });

  it.each([
    ["missing", undefined],
    ["too long", "a".repeat(8193)],
    ["a number", 42 as unknown as string],
  ])("refuses a description that is %s", async (_problem, Description) => {
    // Given a key.
    const simKms = new SimKms();
    const KeyId = await describedKeyId(simKms);

    // When it is given that description.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.updateKeyDescription({ input: { KeyId, Description } }),
    );

    // Then the request is not valid.
    assertInstanceOf(error, SimKmsValidationException);
  });

  it("refuses a key pending deletion", async () => {
    // Given a key on its way out.
    const simKms = new SimKms();
    const KeyId = await describedKeyId(simKms);
    await simKms.scheduleKeyDeletion(new ScheduleKeyDeletionCommand({ KeyId }));

    // When its description is updated, then its state refuses it.
    const Description = faker.lorem.sentence();
    const error = await assertThrowsErrorAsync(
      async () =>
        await simKms.updateKeyDescription(
          new UpdateKeyDescriptionCommand({ KeyId, Description }),
        ),
    );
    assertInstanceOf(error, SimKmsInvalidStateException);
  });
});
