/**
 * Decrypting in simulated KMS what was encrypted outside it.
 */

import { constants, createPublicKey, publicEncrypt } from "node:crypto";

import {
  CreateKeyCommand,
  DecryptCommand,
  GetPublicKeyCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({ KeySpec: "RSA_2048", KeyUsage: "ENCRYPT_DECRYPT" }),
);
const KeyId = created.KeyMetadata?.KeyId;

const fetched = await kms.getPublicKey(new GetPublicKeyCommand({ KeyId }));

const publicKey = createPublicKey({
  key: Buffer.from(fetched.PublicKey ?? new Uint8Array()),
  format: "der",
  type: "spki",
});

// Only the public key is needed from here, so this can run anywhere.
const CiphertextBlob = publicEncrypt(
  {
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  },
  Buffer.from("hunter2", "utf8"),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({
    KeyId,
    CiphertextBlob,
    EncryptionAlgorithm: "RSAES_OAEP_SHA_256",
  }),
);

console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
