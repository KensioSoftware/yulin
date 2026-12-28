import {
  CreateKeyCommand,
  ListKeyRotationsCommand,
  RotateKeyOnDemandCommand,
} from "@aws-sdk/client-kms";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";

describe("KMS ListKeyRotationsCommand", () => {
  async function newKeyId(simAws: SimAws): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it("lists rotations a page at a time, with the first material on request", async () => {
    // Given a key rotated twice.
    const simAws = new SimAws();
    const KeyId = await newKeyId(simAws);
    const rotate = new RotateKeyOnDemandCommand({ KeyId });
    await simAws.kms().rotateKeyOnDemand(rotate);
    await simAws.kms().rotateKeyOnDemand(rotate);

    // When all of its material is listed two at a time.
    const first = await simAws.kms().listKeyRotations(
      new ListKeyRotationsCommand({
        KeyId,
        Limit: 2,
        IncludeKeyMaterial: "ALL_KEY_MATERIAL",
      }),
    );
    const second = await simAws.kms().listKeyRotations(
      new ListKeyRotationsCommand({
        KeyId,
        Limit: 2,
        Marker: first.NextMarker,
        IncludeKeyMaterial: "ALL_KEY_MATERIAL",
      }),
    );

    // Then the first entry is the material the key came with, and only the
    // last entry is in use.
    assertTrue(first.Truncated);
    assertArrayLength(first.Rotations, 2);
    assertUndefined(first.Rotations[0].RotationType);
    assertIdentical(first.Rotations[1].RotationType, "ON_DEMAND");
    assertIdentical(first.Rotations[1].KeyMaterialState, "NON_CURRENT");
    assertArrayLength(second.Rotations, 1);
    assertIdentical(second.Rotations[0].KeyMaterialState, "CURRENT");
  });
});
