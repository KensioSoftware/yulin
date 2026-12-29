import { createHash } from "node:crypto";
import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
  GenerateDataKeyWithoutPlaintextCommand,
  GenerateMacCommand,
  GenerateRandomCommand,
  KMSClient,
  ReEncryptCommand,
  SignCommand,
  VerifyCommand,
  VerifyMacCommand,
} from "@aws-sdk/client-kms";
import {
  CreateAccessKeyCommand,
  CreateUserCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAwsLocalServer } from "../../../serve/index.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../iam/policy/sim-iam-policy-document.factory.js";

describe("Serving KMS over HTTP", () => {
  /**
   * An SDK client given an endpoint and a User's access key.
   */
  async function servedClient(
    simAws: SimAws,
    port: string,
  ): Promise<KMSClient> {
    const username = faker.internet.username();
    await simAws
      .iam()
      .createUser(new CreateUserCommand({ UserName: username }));
    await simAws.iam().putUserPolicy(
      new PutUserPolicyCommand({
        UserName: username,
        PolicyName: "UseKms",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: "kms:*", Resource: "*" },
        }),
      }),
    );
    const { AccessKey } = await simAws
      .iam()
      .createAccessKey(new CreateAccessKeyCommand({ UserName: username }));

    return new KMSClient({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${port}`,
      credentials: {
        accessKeyId: AccessKey.AccessKeyId,
        secretAccessKey: AccessKey.SecretAccessKey,
      },
    });
  }

  it("answers an SDK client given only an endpoint", async () => {
    // Given a served simulation and an SDK client pointed at it.
    const simAws = new SimAws();
    const server = new SimAwsLocalServer({ simAws });
    await server.listen();

    try {
      const client = await servedClient(simAws, server.port);
      const secret = Buffer.from([0x00, 0xff, 0xfe, 0x80]);

      // When it encrypts, moves the ciphertext to another key and decrypts.
      const source = await client.send(new CreateKeyCommand({}));
      const destination = await client.send(new CreateKeyCommand({}));
      const encrypted = await client.send(
        new EncryptCommand({
          KeyId: source.KeyMetadata?.KeyId,
          Plaintext: secret,
        }),
      );
      const moved = await client.send(
        new ReEncryptCommand({
          CiphertextBlob: encrypted.CiphertextBlob,
          DestinationKeyId: destination.KeyMetadata?.KeyId,
        }),
      );
      const decrypted = await client.send(
        new DecryptCommand({ CiphertextBlob: moved.CiphertextBlob }),
      );

      // Then the binary values survive the wire.
      assertIdentical(
        Buffer.from(decrypted.Plaintext ?? []).toString("hex"),
        secret.toString("hex"),
      );
      assertIdentical(decrypted.KeyId, destination.KeyMetadata?.Arn);

      // And a refusal arrives as the error the SDK names.
      const error = await assertThrowsErrorAsync(async () =>
        client.send(
          new DecryptCommand({
            CiphertextBlob: moved.CiphertextBlob,
            EncryptionContext: { tenant: "other" },
          }),
        ),
      );
      assertIdentical(error.name, "InvalidCiphertextException");
    } finally {
      await server.close();
    }
  });

  it("serves digests, MACs and random bytes", async () => {
    // Given a served simulation with a signing key and an HMAC key.
    const simAws = new SimAws();
    const server = new SimAwsLocalServer({ simAws });
    await server.listen();

    try {
      const client = await servedClient(simAws, server.port);
      const signing = await client.send(
        new CreateKeyCommand({
          KeySpec: "ECC_NIST_P256",
          KeyUsage: "SIGN_VERIFY",
        }),
      );
      const hmac = await client.send(
        new CreateKeyCommand({
          KeySpec: "HMAC_256",
          KeyUsage: "GENERATE_VERIFY_MAC",
        }),
      );
      const symmetric = await client.send(new CreateKeyCommand({}));

      // When each kind of key is used.
      const signature = {
        KeyId: signing.KeyMetadata?.KeyId,
        Message: createHash("sha256").update(faker.lorem.word()).digest(),
        MessageType: "DIGEST",
        SigningAlgorithm: "ECDSA_SHA_256",
      } as const;
      const signed = await client.send(new SignCommand(signature));
      const verified = await client.send(
        new VerifyCommand({ ...signature, Signature: signed.Signature }),
      );
      const mac = {
        KeyId: hmac.KeyMetadata?.KeyId,
        Message: Buffer.from(faker.lorem.word()),
        MacAlgorithm: "HMAC_SHA_256",
      } as const;
      const generated = await client.send(new GenerateMacCommand(mac));
      const checked = await client.send(
        new VerifyMacCommand({ ...mac, Mac: generated.Mac }),
      );
      const random = await client.send(
        new GenerateRandomCommand({ NumberOfBytes: 24 }),
      );
      const dataKey = await client.send(
        new GenerateDataKeyWithoutPlaintextCommand({
          KeyId: symmetric.KeyMetadata?.KeyId,
          KeySpec: "AES_256",
        }),
      );

      // Then every operation answers.
      assertTrue(verified.SignatureValid);
      assertTrue(checked.MacValid);
      assertIdentical(random.Plaintext?.length, 24);
      assertIdentical(dataKey.KeyId, symmetric.KeyMetadata?.Arn);
    } finally {
      await server.close();
    }
  });
});
