/**
 * Signing the digest of a message too large for simulated KMS to take whole.
 */

import { createHash, createPublicKey, verify } from "node:crypto";

import {
  CreateKeyCommand,
  GetPublicKeyCommand,
  SignCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({ KeySpec: "ECC_NIST_P256", KeyUsage: "SIGN_VERIFY" }),
);
const KeyId = created.KeyMetadata?.KeyId;

const document = Buffer.alloc(1_000_000, "order-1234");

const signed = await kms.sign(
  new SignCommand({
    KeyId,
    Message: createHash("sha256").update(document).digest(),
    MessageType: "DIGEST",
    SigningAlgorithm: "ECDSA_SHA_256",
  }),
);

const fetched = await kms.getPublicKey(new GetPublicKeyCommand({ KeyId }));
const publicKey = createPublicKey({
  key: Buffer.from(fetched.PublicKey ?? new Uint8Array()),
  format: "der",
  type: "spki",
});

console.log(
  verify("sha256", document, publicKey, signed.Signature ?? new Uint8Array()),
); // true
