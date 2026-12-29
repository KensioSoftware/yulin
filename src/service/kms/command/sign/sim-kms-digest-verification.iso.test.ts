import { createHash } from "node:crypto";
import { SignCommand, VerifyCommand } from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertInstanceOf,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimKmsInvalidSignatureException } from "../../error/sim-kms.error.js";
import {
  simKmsSigningAlgorithmCases,
  simKmsSigningKeyId,
} from "./sim-kms-signing-key.fixture.js";

describe("KMS verification with MessageType DIGEST", () => {
  it.each(simKmsSigningAlgorithmCases)(
    "treats a digest and its message as the same thing with %s %s",
    async (keySpec, SigningAlgorithm, hash) => {
      // Given a message signed whole, and the same message signed as a digest.
      const simAws = new SimAws();
      const KeyId = await simKmsSigningKeyId(simAws, keySpec);
      const message = Buffer.from(faker.lorem.paragraph());
      const digest = createHash(hash).update(message).digest();

      const signedWhole = await simAws
        .kms()
        .sign(new SignCommand({ KeyId, Message: message, SigningAlgorithm }));
      const signedDigest = await simAws.kms().sign(
        new SignCommand({
          KeyId,
          Message: digest,
          MessageType: "DIGEST",
          SigningAlgorithm,
        }),
      );

      // When each signature is verified by the other form.
      const wholeByDigest = await simAws.kms().verify(
        new VerifyCommand({
          KeyId,
          Message: digest,
          MessageType: "DIGEST",
          Signature: signedWhole.Signature,
          SigningAlgorithm,
        }),
      );
      const digestByWhole = await simAws.kms().verify(
        new VerifyCommand({
          KeyId,
          Message: message,
          MessageType: "RAW",
          Signature: signedDigest.Signature,
          SigningAlgorithm,
        }),
      );

      // Then both check out.
      assertTrue(wholeByDigest.SignatureValid);
      assertTrue(digestByWhole.SignatureValid);
    },
  );

  it.each(simKmsSigningAlgorithmCases)(
    "refuses a signature over another digest with %s %s",
    async (keySpec, SigningAlgorithm, hash) => {
      // Given a signature over one digest.
      const simAws = new SimAws();
      const KeyId = await simKmsSigningKeyId(simAws, keySpec);
      const signed = await simAws.kms().sign(
        new SignCommand({
          KeyId,
          Message: createHash(hash).update("signed").digest(),
          MessageType: "DIGEST",
          SigningAlgorithm,
        }),
      );

      // When it is checked against another digest.
      const error = await assertThrowsErrorAsync(async () =>
        simAws.kms().verify(
          new VerifyCommand({
            KeyId,
            Message: createHash(hash).update("not signed").digest(),
            MessageType: "DIGEST",
            Signature: signed.Signature,
            SigningAlgorithm,
          }),
        ),
      );

      // Then it does not check out.
      assertInstanceOf(error, SimKmsInvalidSignatureException);
    },
  );

  it.each([
    ["ECC_NIST_P256", "ECDSA_SHA_256", "bytes that are not DER", [1, 2, 3]],
    [
      "ECC_NIST_P256",
      "ECDSA_SHA_256",
      "a DER signature of zeros",
      [0x30, 6, 2, 1, 0, 2, 1, 0],
    ],
    ["RSA_2048", "RSASSA_PSS_SHA_256", "a short signature", [1, 2, 3]],
    [
      "RSA_2048",
      "RSASSA_PSS_SHA_256",
      "a signature larger than the modulus",
      Array.from({ length: 256 }, () => 0xff),
    ],
    [
      "RSA_2048",
      "RSASSA_PSS_SHA_256",
      "a signature of the right size that nothing signed",
      Array.from({ length: 256 }, () => 1),
    ],
    ["RSA_2048", "RSASSA_PKCS1_V1_5_SHA_256", "a short signature", [1, 2, 3]],
  ] as const)(
    "refuses, for %s %s, %s",
    async (keySpec, SigningAlgorithm, _description, signature) => {
      // Given a signing key and a digest.
      const simAws = new SimAws();
      const KeyId = await simKmsSigningKeyId(simAws, keySpec);

      // When something that is no signature at all is checked against it.
      const error = await assertThrowsErrorAsync(async () =>
        simAws.kms().verify(
          new VerifyCommand({
            KeyId,
            Message: createHash("sha256").update("zone apex").digest(),
            MessageType: "DIGEST",
            Signature: Uint8Array.from(signature),
            SigningAlgorithm,
          }),
        ),
      );

      // Then it fails to verify, the same as a wrong signature does.
      assertInstanceOf(error, SimKmsInvalidSignatureException);
    },
  );
});
