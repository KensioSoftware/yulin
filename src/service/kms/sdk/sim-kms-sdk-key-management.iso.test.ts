import {
  CreateAliasCommand,
  CreateKeyCommand,
  DescribeKeyCommand,
  DisableKeyRotationCommand,
  EnableKeyRotationCommand,
  GetKeyRotationStatusCommand,
  KMSClient,
  ListKeyRotationsCommand,
  RotateKeyOnDemandCommand,
  UpdateAliasCommand,
  UpdateKeyDescriptionCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimSdk } from "../../../sdk/index.js";

describe("KMS key management through the SDK", () => {
  it("routes every rotation Command", async () => {
    // Given an intercepted client and a key.
    using simSdk = new SimSdk();
    simSdk.intercept(KMSClient);
    const client = new KMSClient({ region: "eu-west-2" });
    const { KeyMetadata } = await client.send(new CreateKeyCommand({}));
    const KeyId = KeyMetadata?.KeyId;

    // When SDK code turns rotation on, rotates now, and turns it off.
    await client.send(new EnableKeyRotationCommand({ KeyId }));
    const on = await client.send(new GetKeyRotationStatusCommand({ KeyId }));
    await client.send(new RotateKeyOnDemandCommand({ KeyId }));
    const listed = await client.send(new ListKeyRotationsCommand({ KeyId }));
    await client.send(new DisableKeyRotationCommand({ KeyId }));
    const off = await client.send(new GetKeyRotationStatusCommand({ KeyId }));

    // Then each one reached the key.
    assertTrue(on.KeyRotationEnabled ?? false);
    assertIdentical(on.RotationPeriodInDays, 365);
    assertArrayLength(listed.Rotations ?? [], 1);
    assertFalse(off.KeyRotationEnabled ?? true);
  });

  it("routes UpdateAlias and UpdateKeyDescription", async () => {
    // Given an intercepted client, and an alias of one key.
    using simSdk = new SimSdk();
    simSdk.intercept(KMSClient);
    const client = new KMSClient({ region: "eu-west-2" });
    const first = await client.send(new CreateKeyCommand({}));
    const second = await client.send(new CreateKeyCommand({}));
    const AliasName = `alias/${faker.string.uuid()}`;
    const Description = faker.lorem.sentence();
    await client.send(
      new CreateAliasCommand({
        AliasName,
        TargetKeyId: first.KeyMetadata?.KeyId,
      }),
    );

    // When the other key takes the alias and a description.
    const KeyId = second.KeyMetadata?.KeyId;
    await client.send(
      new UpdateAliasCommand({ AliasName, TargetKeyId: KeyId }),
    );
    await client.send(new UpdateKeyDescriptionCommand({ KeyId, Description }));

    // Then the alias describes the other key.
    const { KeyMetadata } = await client.send(
      new DescribeKeyCommand({ KeyId: AliasName }),
    );
    assertIdentical(KeyMetadata?.KeyId, KeyId);
    assertIdentical(KeyMetadata?.Description, Description);
  });
});
