import {
  CreateKeyCommand,
  DescribeKeyCommand,
  EncryptCommand,
  GenerateMacCommand,
  type KeySpec,
  type MacAlgorithmSpec,
  VerifyMacCommand,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKmsInvalidKeyUsageException,
  SimKmsInvalidMacException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";

describe("KMS message authentication codes", () => {
  /**
   * Each HMAC key spec, its algorithm and the length of a MAC in bytes.
   */
  const specs: readonly [KeySpec, MacAlgorithmSpec, number][] = [
    ["HMAC_224", "HMAC_SHA_224", 28],
    ["HMAC_256", "HMAC_SHA_256", 32],
    ["HMAC_384", "HMAC_SHA_384", 48],
    ["HMAC_512", "HMAC_SHA_512", 64],
  ];

  async function hmacKeyId(
    simAws: SimAws,
    keySpec: KeySpec = "HMAC_256",
  ): Promise<string> {
    const created = await simAws.kms().createKey(
      new CreateKeyCommand({
        KeySpec: keySpec,
        KeyUsage: "GENERATE_VERIFY_MAC",
      }),
    );
    assertNonNullable(created.KeyMetadata);

    return created.KeyMetadata.KeyId;
  }

  it.each(specs)(
    "generates and verifies a MAC with %s",
    async (keySpec, MacAlgorithm, length) => {
      // Given an HMAC key and a message.
      const simAws = new SimAws();
      const KeyId = await hmacKeyId(simAws, keySpec);
      const Message = Buffer.from(faker.lorem.paragraph());

      // When a MAC is generated twice, and one is verified.
      const first = await simAws
        .kms()
        .generateMac(new GenerateMacCommand({ KeyId, Message, MacAlgorithm }));
      const second = await simAws
        .kms()
        .generateMac(new GenerateMacCommand({ KeyId, Message, MacAlgorithm }));
      const verified = await simAws.kms().verifyMac(
        new VerifyMacCommand({
          KeyId,
          Message,
          Mac: first.Mac,
          MacAlgorithm,
        }),
      );

      // Then it is as long as the hash, the same each time, and checks out.
      assertIdentical(first.Mac?.length, length);
      assertNonNullable(first.Mac);
      assertNonNullable(second.Mac);
      assertTrue(Buffer.from(first.Mac).equals(second.Mac));
      assertTrue(verified.MacValid);
      assertIdentical(verified.MacAlgorithm, MacAlgorithm);
    },
  );

  it("describes the MAC algorithm and no other kind", async () => {
    // Given an HMAC key.
    const simAws = new SimAws();
    const KeyId = await hmacKeyId(simAws);

    // When it is described.
    const { KeyMetadata } = await simAws
      .kms()
      .describeKey(new DescribeKeyCommand({ KeyId }));

    // Then the metadata lists what it is for.
    assertObjectEquals(KeyMetadata?.MacAlgorithms, ["HMAC_SHA_256"]);
    assertUndefined(KeyMetadata.EncryptionAlgorithms);
    assertUndefined(KeyMetadata.SigningAlgorithms);
  });

  it("fails to verify another message, key or length of MAC", async () => {
    // Given a MAC over one message.
    const simAws = new SimAws();
    const KeyId = await hmacKeyId(simAws);
    const otherKeyId = await hmacKeyId(simAws);
    const Message = Buffer.from(faker.string.uuid());
    const { Mac } = await simAws.kms().generateMac(
      new GenerateMacCommand({
        KeyId,
        Message,
        MacAlgorithm: "HMAC_SHA_256",
      }),
    );
    assertNonNullable(Mac);

    // When it is checked against another message, another key, and cut short.
    const errors = await Promise.all(
      [
        { KeyId, Message: Buffer.from(faker.string.uuid()), Mac },
        { KeyId: otherKeyId, Message, Mac },
        { KeyId, Message, Mac: Mac.subarray(0, 16) },
      ].map(async (input) =>
        assertThrowsErrorAsync(async () =>
          simAws
            .kms()
            .verifyMac(
              new VerifyMacCommand({ ...input, MacAlgorithm: "HMAC_SHA_256" }),
            ),
        ),
      ),
    );

    // Then each fails with the error real KMS raises.
    for (const error of errors) {
      assertInstanceOf(error, SimKmsInvalidMacException);
      assertIdentical(error.name, "KMSInvalidMacException");
    }
  });

  it("refuses an algorithm the key does not have", async () => {
    // Given an HMAC_256 key.
    const simAws = new SimAws();
    const KeyId = await hmacKeyId(simAws);
    const Message = Buffer.from(faker.lorem.word());

    // When another algorithm is named, and when none is.
    const another = await assertThrowsErrorAsync(async () =>
      simAws.kms().generateMac(
        new GenerateMacCommand({
          KeyId,
          Message,
          MacAlgorithm: "HMAC_SHA_512",
        }),
      ),
    );
    const none = await assertThrowsErrorAsync(async () =>
      simAws
        .kms()
        .generateMac({ input: { KeyId, Message, MacAlgorithm: undefined } }),
    );

    // Then the first does not suit the key and the second is malformed.
    assertInstanceOf(another, SimKmsInvalidKeyUsageException);
    assertInstanceOf(none, SimKmsValidationException);
  });

  it("refuses a message over 4096 bytes", async () => {
    // Given an HMAC key.
    const simAws = new SimAws();
    const KeyId = await hmacKeyId(simAws);

    // When a longer message is given.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kms().generateMac(
        new GenerateMacCommand({
          KeyId,
          Message: Buffer.alloc(4097),
          MacAlgorithm: "HMAC_SHA_256",
        }),
      ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimKmsValidationException);
  });

  it("keeps HMAC keys and encryption keys to their own operations", async () => {
    // Given an HMAC key and an encryption key.
    const simAws = new SimAws();
    const hmacKey = await hmacKeyId(simAws);
    const created = await simAws.kms().createKey(new CreateKeyCommand({}));
    const bytes = Buffer.from(faker.lorem.word());

    // When each is used as the other.
    const encrypting = await assertThrowsErrorAsync(async () =>
      simAws.kms().encrypt(
        new EncryptCommand({
          KeyId: hmacKey,
          Plaintext: bytes,
        }),
      ),
    );
    const generating = await assertThrowsErrorAsync(async () =>
      simAws.kms().generateMac(
        new GenerateMacCommand({
          KeyId: created.KeyMetadata?.KeyId,
          Message: bytes,
          MacAlgorithm: "HMAC_SHA_256",
        }),
      ),
    );

    // Then both are refused for the key's usage.
    assertInstanceOf(encrypting, SimKmsInvalidKeyUsageException);
    assertInstanceOf(generating, SimKmsInvalidKeyUsageException);
  });
});
