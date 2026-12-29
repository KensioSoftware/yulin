import {
  CreateKeyCommand,
  DecryptCommand,
  DisableKeyCommand,
  EncryptCommand,
  ReEncryptCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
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
  SimKmsDisabledException,
  SimKmsIncorrectKeyException,
  SimKmsInvalidCiphertextException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";

describe("KMS ReEncrypt", () => {
  async function keyArn(
    simAws: SimAws,
    input: CreateKeyCommand["input"] = {},
  ): Promise<string> {
    const created = await simAws.kms().createKey(new CreateKeyCommand(input));
    assertNonNullable(created.KeyMetadata?.Arn);

    return created.KeyMetadata.Arn;
  }

  async function encrypted(
    simAws: SimAws,
    KeyId: string,
    secret: string,
    EncryptionContext?: Record<string, string>,
  ): Promise<Uint8Array> {
    const output = await simAws.kms().encrypt(
      new EncryptCommand({
        KeyId,
        Plaintext: Buffer.from(secret),
        EncryptionContext,
      }),
    );
    assertNonNullable(output.CiphertextBlob);

    return output.CiphertextBlob;
  }

  it("moves a ciphertext to another key and encryption context", async () => {
    // Given a ciphertext bound to one key and context.
    const simAws = new SimAws();
    const source = await keyArn(simAws);
    const destination = await keyArn(simAws);
    const secret = faker.internet.password();
    const oldContext = { tenant: faker.string.uuid() };
    const newContext = { tenant: faker.string.uuid() };
    const blob = await encrypted(simAws, source, secret, oldContext);

    // When it is encrypted again under another key and context.
    const output = await simAws.kms().reEncrypt(
      new ReEncryptCommand({
        CiphertextBlob: blob,
        SourceEncryptionContext: oldContext,
        DestinationKeyId: destination,
        DestinationEncryptionContext: newContext,
      }),
    );

    // Then the response names both keys and algorithms.
    assertIdentical(output.SourceKeyId, source);
    assertIdentical(output.KeyId, destination);
    assertIdentical(output.SourceEncryptionAlgorithm, "SYMMETRIC_DEFAULT");
    assertIdentical(output.DestinationEncryptionAlgorithm, "SYMMETRIC_DEFAULT");

    // And the new ciphertext decrypts under the new key and context.
    const decrypted = await simAws.kms().decrypt(
      new DecryptCommand({
        KeyId: destination,
        CiphertextBlob: output.CiphertextBlob,
        EncryptionContext: newContext,
      }),
    );
    assertIdentical(
      Buffer.from(decrypted.Plaintext ?? []).toString("utf8"),
      secret,
    );
  });

  it("moves a ciphertext from a symmetric key to an RSA key and back", async () => {
    // Given a symmetric key, an RSA encryption key and a symmetric ciphertext.
    const simAws = new SimAws();
    const symmetric = await keyArn(simAws);
    const rsa = await keyArn(simAws, {
      KeySpec: "RSA_2048",
      KeyUsage: "ENCRYPT_DECRYPT",
    });
    const secret = faker.internet.password();

    // When it is moved to the RSA key and back.
    const outward = await simAws.kms().reEncrypt(
      new ReEncryptCommand({
        CiphertextBlob: await encrypted(simAws, symmetric, secret),
        DestinationKeyId: rsa,
        DestinationEncryptionAlgorithm: "RSAES_OAEP_SHA_256",
      }),
    );
    const back = await simAws.kms().reEncrypt(
      new ReEncryptCommand({
        CiphertextBlob: outward.CiphertextBlob,
        SourceKeyId: rsa,
        SourceEncryptionAlgorithm: "RSAES_OAEP_SHA_256",
        DestinationKeyId: symmetric,
      }),
    );

    // Then the secret survives both moves.
    const decrypted = await simAws
      .kms()
      .decrypt(new DecryptCommand({ CiphertextBlob: back.CiphertextBlob }));
    assertIdentical(
      Buffer.from(decrypted.Plaintext ?? []).toString("utf8"),
      secret,
    );
  });

  it("needs a SourceKeyId for an RSA ciphertext", async () => {
    // Given a symmetric destination key.
    const simAws = new SimAws();
    const destination = await keyArn(simAws);
    const CiphertextBlob = Buffer.from(faker.string.alphanumeric(256));

    // When an RSA algorithm is named for the source and no key is.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().reEncrypt(
        new ReEncryptCommand({
          CiphertextBlob,
          SourceEncryptionAlgorithm: "RSAES_OAEP_SHA_256",
          DestinationKeyId: destination,
        }),
      ),
    );

    // Then the request is refused, since the ciphertext does not name its key.
    assertInstanceOf(error, SimKmsValidationException);
  });

  it("refuses the wrong source context or source key", async () => {
    // Given a ciphertext bound to a context.
    const simAws = new SimAws();
    const source = await keyArn(simAws);
    const destination = await keyArn(simAws);
    const context = { tenant: faker.string.uuid() };
    const blob = await encrypted(
      simAws,
      source,
      faker.internet.password(),
      context,
    );

    // When it is encrypted again without the context, and naming another key.
    const withoutContext = await assertThrowsErrorAsync(async () =>
      simAws.kms().reEncrypt(
        new ReEncryptCommand({
          CiphertextBlob: blob,
          DestinationKeyId: destination,
        }),
      ),
    );
    const wrongKey = await assertThrowsErrorAsync(async () =>
      simAws.kms().reEncrypt(
        new ReEncryptCommand({
          CiphertextBlob: blob,
          SourceEncryptionContext: context,
          SourceKeyId: destination,
          DestinationKeyId: destination,
        }),
      ),
    );

    // Then each fails the way Decrypt does.
    assertInstanceOf(withoutContext, SimKmsInvalidCiphertextException);
    assertInstanceOf(wrongKey, SimKmsIncorrectKeyException);
  });

  it("refuses a disabled destination key", async () => {
    // Given a destination key that has been disabled.
    const simAws = new SimAws();
    const source = await keyArn(simAws);
    const destination = await keyArn(simAws);
    const blob = await encrypted(simAws, source, faker.internet.password());
    await simAws
      .kms()
      .disableKey(new DisableKeyCommand({ KeyId: destination }));

    // When a ciphertext is moved to it.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().reEncrypt(
        new ReEncryptCommand({
          CiphertextBlob: blob,
          DestinationKeyId: destination,
        }),
      ),
    );

    // Then the key cannot be used.
    assertInstanceOf(error, SimKmsDisabledException);
  });

  it.each([
    ["kms:ReEncryptFrom", "kms:ReEncryptTo"],
    ["kms:ReEncryptTo", "kms:ReEncryptFrom"],
  ])("is refused to a Role allowed only %s", async (allowed, missing) => {
    // Given a Role holding one of the two permissions.
    const simAws = new SimAws();
    const source = await keyArn(simAws);
    const destination = await keyArn(simAws);
    const blob = await encrypted(simAws, source, faker.internet.password());
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: [allowed] },
      simAws,
    );

    // When it moves a ciphertext.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().reEncrypt(
        new ReEncryptCommand({
          CiphertextBlob: blob,
          DestinationKeyId: destination,
        }),
        { caller: { kind: "arn", arn: role.Arn } },
      ),
    );

    // Then the other half is what it is refused for.
    assertInstanceOf(error, SimKmsAccessDeniedException);
    assertStringIncludes(error.message, missing);
  });
});
