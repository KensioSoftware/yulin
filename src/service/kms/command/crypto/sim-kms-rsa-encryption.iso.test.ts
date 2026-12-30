import { constants, createPublicKey, publicEncrypt } from "node:crypto";
import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
  type EncryptionAlgorithmSpec,
  GenerateDataKeyCommand,
  GetPublicKeyCommand,
  type KeySpec,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKmsInvalidCiphertextException,
  SimKmsInvalidKeyUsageException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";

describe("KMS encryption with an RSA key", () => {
  /**
   * The plaintext limits the KMS API reference gives for Encrypt.
   */
  const limits: readonly [KeySpec, EncryptionAlgorithmSpec, number][] = [
    ["RSA_2048", "RSAES_OAEP_SHA_1", 214],
    ["RSA_2048", "RSAES_OAEP_SHA_256", 190],
    ["RSA_3072", "RSAES_OAEP_SHA_1", 342],
    ["RSA_3072", "RSAES_OAEP_SHA_256", 318],
  ];

  async function rsaKeyId(
    simAws: SimAws,
    keySpec: KeySpec = "RSA_2048",
  ): Promise<string> {
    const created = await simAws.kms().createKey(
      new CreateKeyCommand({
        KeySpec: keySpec,
        KeyUsage: "ENCRYPT_DECRYPT",
      }),
    );
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it.each(limits)(
    "encrypts up to the %s %s limit of %i bytes",
    async (keySpec, EncryptionAlgorithm, limit) => {
      // Given an RSA encryption key and a plaintext exactly at the limit.
      const simAws = new SimAws();
      const KeyId = await rsaKeyId(simAws, keySpec);
      const plaintext = Buffer.alloc(limit, faker.string.alphanumeric(1));

      // When it is encrypted and decrypted.
      const encrypted = await simAws.kms().encrypt(
        new EncryptCommand({
          KeyId,
          Plaintext: plaintext,
          EncryptionAlgorithm,
        }),
      );
      const decrypted = await simAws.kms().decrypt(
        new DecryptCommand({
          KeyId,
          CiphertextBlob: encrypted.CiphertextBlob,
          EncryptionAlgorithm,
        }),
      );

      // Then it round trips, and both responses name the algorithm.
      assertIdentical(
        Buffer.from(decrypted.Plaintext ?? []).toString("hex"),
        plaintext.toString("hex"),
      );
      assertIdentical(encrypted.EncryptionAlgorithm, EncryptionAlgorithm);
      assertIdentical(decrypted.EncryptionAlgorithm, EncryptionAlgorithm);

      // And one more byte is refused.
      const error = await assertThrowsErrorAsync(async () =>
        simAws.kms().encrypt(
          new EncryptCommand({
            KeyId,
            Plaintext: Buffer.alloc(limit + 1),
            EncryptionAlgorithm,
          }),
        ),
      );
      assertInstanceOf(error, SimKmsValidationException);
    },
  );

  it("decrypts what was encrypted outside KMS with the public key", async () => {
    // Given the public key of an RSA encryption key, taken out of KMS.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);
    const fetched = await simAws
      .kms()
      .getPublicKey(new GetPublicKeyCommand({ KeyId }));
    assertNonNullable(fetched.PublicKey);
    const key = createPublicKey({
      key: Buffer.from(fetched.PublicKey),
      format: "der",
      type: "spki",
    });

    // When Node encrypts with it, and KMS decrypts.
    const secret = faker.internet.password();
    const CiphertextBlob = publicEncrypt(
      {
        key,
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha256",
      },
      Buffer.from(secret),
    );
    const decrypted = await simAws.kms().decrypt(
      new DecryptCommand({
        KeyId,
        CiphertextBlob,
        EncryptionAlgorithm: "RSAES_OAEP_SHA_256",
      }),
    );

    // Then the plaintext comes back.
    assertIdentical(
      Buffer.from(decrypted.Plaintext ?? []).toString("utf8"),
      secret,
    );
  });

  it("reports its encryption algorithms and no signing ones", async () => {
    // Given an RSA encryption key.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);

    // When its public key is asked for.
    const fetched = await simAws
      .kms()
      .getPublicKey(new GetPublicKeyCommand({ KeyId }));

    // Then only the algorithms it can be used with are listed.
    assertObjectEquals(fetched.EncryptionAlgorithms, [
      "RSAES_OAEP_SHA_1",
      "RSAES_OAEP_SHA_256",
    ]);
    assertUndefined(fetched.SigningAlgorithms);
    assertIdentical(fetched.KeyUsage, "ENCRYPT_DECRYPT");
  });

  it("refuses a ciphertext decrypted with the other algorithm", async () => {
    // Given a ciphertext made with SHA-256.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);
    const Plaintext = Buffer.from(faker.lorem.word());
    const encrypted = await simAws.kms().encrypt(
      new EncryptCommand({
        KeyId,
        Plaintext,
        EncryptionAlgorithm: "RSAES_OAEP_SHA_256",
      }),
    );

    // When it is decrypted with SHA-1.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().decrypt(
        new DecryptCommand({
          KeyId,
          CiphertextBlob: encrypted.CiphertextBlob,
          EncryptionAlgorithm: "RSAES_OAEP_SHA_1",
        }),
      ),
    );

    // Then it cannot be read.
    assertInstanceOf(error, SimKmsInvalidCiphertextException);
  });

  it("refuses an encryption context", async () => {
    // Given an RSA encryption key.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);
    const Plaintext = Buffer.from(faker.lorem.word());

    // When an encryption context is given, which RSA cannot bind.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId,
          Plaintext,
          EncryptionAlgorithm: "RSAES_OAEP_SHA_256",
          EncryptionContext: { tenant: faker.company.name() },
        }),
      ),
    );

    // Then the request is refused rather than the context dropped.
    assertInstanceOf(error, SimKmsValidationException);
    assertStringIncludes(error.message, "EncryptionContext cannot be used");
  });

  it("refuses to go without an encryption algorithm", async () => {
    // Given an RSA encryption key, where the default algorithm is symmetric.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);
    const Plaintext = Buffer.from(faker.lorem.word());

    // When a value is encrypted with no algorithm named.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId,
          Plaintext,
        }),
      ),
    );

    // Then the default does not suit the key.
    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
  });

  it("refuses to generate a data key", async () => {
    // Given an RSA encryption key.
    const simAws = new SimAws();
    const KeyId = await rsaKeyId(simAws);

    // When a data key is asked for, which takes a symmetric key.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .kms()
        .generateDataKey(
          new GenerateDataKeyCommand({ KeyId, KeySpec: "AES_256" }),
        ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimKmsInvalidKeyUsageException);
  });
});
