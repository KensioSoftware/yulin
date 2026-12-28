/**
 * Moving a simulated KMS ciphertext to another key.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EncryptCommand,
  ReEncryptCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const oldKey = await kms.createKey(new CreateKeyCommand({}));
const newKey = await kms.createKey(new CreateKeyCommand({}));

const encrypted = await kms.encrypt(
  new EncryptCommand({
    KeyId: oldKey.KeyMetadata?.Arn,
    Plaintext: Buffer.from("hunter2", "utf8"),
  }),
);

const moved = await kms.reEncrypt(
  new ReEncryptCommand({
    CiphertextBlob: encrypted.CiphertextBlob,
    DestinationKeyId: newKey.KeyMetadata?.Arn,
  }),
);

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: moved.CiphertextBlob }),
);

console.log(decrypted.KeyId === newKey.KeyMetadata?.Arn); // true
console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
