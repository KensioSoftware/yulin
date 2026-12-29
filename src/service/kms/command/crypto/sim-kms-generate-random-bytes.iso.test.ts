import {
  CreateKeyCommand,
  DecryptCommand,
  GenerateDataKeyCommand,
  GenerateDataKeyWithoutPlaintextCommand,
  GenerateRandomCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimKmsAccessDeniedException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";

describe("KMS random bytes", () => {
  async function keyId(simAws: SimAws): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it("generates a data key without its plaintext", async () => {
    // Given a symmetric key.
    const simAws = new SimAws();
    const KeyId = await keyId(simAws);
    const EncryptionContext = { tenant: faker.string.uuid() };

    // When a data key is generated for later.
    const dataKey = await simAws.kms().generateDataKeyWithoutPlaintext(
      new GenerateDataKeyWithoutPlaintextCommand({
        KeyId,
        KeySpec: "AES_128",
        EncryptionContext,
      }),
    );

    // Then the response holds no plaintext.
    assertFalse("Plaintext" in dataKey);

    // And decrypting it later gives a key of the length asked for.
    const decrypted = await simAws.kms().decrypt(
      new DecryptCommand({
        CiphertextBlob: dataKey.CiphertextBlob,
        EncryptionContext,
      }),
    );
    assertIdentical(decrypted.Plaintext?.length, 16);
  });

  it("authorizes a data key without plaintext as its own action", async () => {
    // Given a Role allowed only to make data keys it cannot read.
    const simAws = new SimAws();
    const KeyId = await keyId(simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["kms:GenerateDataKeyWithoutPlaintext"] },
      simAws,
    );
    const options = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it makes one, and then asks for one in the clear.
    const dataKey = await simAws.kms().generateDataKeyWithoutPlaintext(
      new GenerateDataKeyWithoutPlaintextCommand({
        KeyId,
        KeySpec: "AES_256",
      }),
      options,
    );
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .kms()
        .generateDataKey(
          new GenerateDataKeyCommand({ KeyId, KeySpec: "AES_256" }),
          options,
        ),
    );

    // Then only the first is allowed.
    assertNonNullable(dataKey.CiphertextBlob);
    assertInstanceOf(error, SimKmsAccessDeniedException);
  });

  it("generates random bytes of the length asked for", async () => {
    // Given a simulation with no keys.
    const simAws = new SimAws();
    const NumberOfBytes = faker.number.int({ min: 16, max: 1024 });

    // When random bytes are asked for twice.
    const first = await simAws
      .kms()
      .generateRandom(new GenerateRandomCommand({ NumberOfBytes }));
    const second = await simAws
      .kms()
      .generateRandom(new GenerateRandomCommand({ NumberOfBytes }));

    // Then each is that long, and they differ.
    assertIdentical(first.Plaintext?.length, NumberOfBytes);
    assertNonNullable(second.Plaintext);
    assertFalse(Buffer.from(first.Plaintext ?? []).equals(second.Plaintext));
  });

  it.each([undefined, 0, 1025])(
    "refuses NumberOfBytes %s",
    async (NumberOfBytes) => {
      // Given a simulation.
      const simAws = new SimAws();

      // When a length outside 1 to 1024 is asked for.
      const error = await assertThrowsErrorAsync(async () =>
        simAws
          .kms()
          .generateRandom(new GenerateRandomCommand({ NumberOfBytes })),
      );

      // Then it is refused.
      assertInstanceOf(error, SimKmsValidationException);
    },
  );

  it.each([
    ["DryRun", { DryRun: true }],
    ["GrantTokens", { GrantTokens: [faker.string.alphanumeric(32)] }],
    ["Recipient", { Recipient: { AttestationDocument: Buffer.from("a") } }],
  ])("refuses %s on a data key by name", async (name, input) => {
    // Given a symmetric key.
    const simAws = new SimAws();
    const KeyId = await keyId(simAws);

    // When a parameter with no simulated behaviour is given.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .kms()
        .generateDataKey(
          new GenerateDataKeyCommand({ KeyId, KeySpec: "AES_256", ...input }),
        ),
    );

    // Then the refusal names it.
    assertInstanceOf(error, SimKmsValidationException);
    assertStringIncludes(error.message, `${name} is not simulated`);
  });
});
