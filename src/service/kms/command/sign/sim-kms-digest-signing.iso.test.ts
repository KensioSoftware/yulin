import { constants, createHash, verify } from "node:crypto";
import { SignCommand } from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import { assertNonNullable, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  simKmsPublicKeyOf,
  simKmsSigningAlgorithmCases,
  simKmsSigningKeyId,
} from "./sim-kms-signing-key.fixture.js";

describe("KMS signing with MessageType DIGEST", () => {
  it.each(simKmsSigningAlgorithmCases)(
    "signs a digest with %s %s that verifies against the message in Node",
    async (keySpec, SigningAlgorithm, hash) => {
      // Given a signing key, and messages hashed by the caller. Several are
      // signed because a signature is random and its encoding varies with it.
      const simAws = new SimAws();
      const KeyId = await simKmsSigningKeyId(simAws, keySpec);
      const publicKey = await simKmsPublicKeyOf(simAws, KeyId);
      const messages = faker.helpers.multiple(
        () => Buffer.from(faker.lorem.paragraph()),
        { count: 25 },
      );

      // When each digest is signed.
      const signatures = await Promise.all(
        messages.map(async (message) => {
          const signed = await simAws.kms().sign(
            new SignCommand({
              KeyId,
              Message: createHash(hash).update(message).digest(),
              MessageType: "DIGEST",
              SigningAlgorithm,
            }),
          );
          assertNonNullable(signed.Signature);

          return { message, signature: signed.Signature };
        }),
      );

      // Then Node's own verifier, which hashes the message itself, accepts
      // every one. The PSS salt length is pinned to what KMS documents.
      const key = SigningAlgorithm.startsWith("RSASSA_PSS")
        ? {
            key: publicKey,
            padding: constants.RSA_PKCS1_PSS_PADDING,
            saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
          }
        : publicKey;

      for (const { message, signature } of signatures) {
        assertTrue(verify(hash, message, key, signature));
      }
    },
  );
});
