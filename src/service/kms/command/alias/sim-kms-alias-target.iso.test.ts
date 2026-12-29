import {
  CreateAliasCommand,
  CreateKeyCommand,
  UpdateAliasCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimKmsNotFoundException } from "../../error/sim-kms.error.js";
import { SimKms } from "../../sim-kms.js";

describe("The key a KMS alias is pointed at", () => {
  async function newKeyId(simKms: SimKms): Promise<string> {
    const created = await simKms.createKey(new CreateKeyCommand({}));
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

  it.each(["", "arn:aws:kms:us-east-1:000000000000:"])(
    "refuses an alias as the target, named as '%salias/...'",
    async (prefix) => {
      // Given an alias, and another alias of a key it could move to.
      const simKms = new SimKms();
      const keyId = await newKeyId(simKms);
      const AliasName = await newAliasName(simKms, keyId);
      const other = await newAliasName(simKms, await newKeyId(simKms));
      const TargetKeyId = `${prefix}${other}`;

      // When a new alias or the old one is pointed at it, then both fail.
      const creation = await assertThrowsErrorAsync(
        async () => await newAliasName(simKms, TargetKeyId),
      );
      const update = await assertThrowsErrorAsync(
        async () =>
          await simKms.updateAlias(
            new UpdateAliasCommand({ AliasName, TargetKeyId }),
          ),
      );
      assertInstanceOf(creation, SimKmsNotFoundException);
      assertInstanceOf(update, SimKmsNotFoundException);
      assertIdentical(simKms.findKey(AliasName)?.keyId, keyId);
    },
  );
});
