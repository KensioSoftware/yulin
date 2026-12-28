/**
 * Rotating a key, then decrypting a value encrypted before the rotation.
 */

import {
  CreateKeyCommand,
  DecryptCommand,
  EnableKeyRotationCommand,
  EncryptCommand,
  ListKeyRotationsCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(new CreateKeyCommand({}));
const KeyId = created.KeyMetadata?.KeyId;

await kms.enableKeyRotation(
  new EnableKeyRotationCommand({ KeyId, RotationPeriodInDays: 90 }),
);

const encrypted = await kms.encrypt(
  new EncryptCommand({ KeyId, Plaintext: Buffer.from("hunter2", "utf8") }),
);

await simAws.clock().advanceBy({ days: 90 });

const listed = await kms.listKeyRotations(
  new ListKeyRotationsCommand({ KeyId }),
);
console.log(listed.Rotations.length); // 1
console.log(listed.Rotations[0]?.RotationType); // "AUTOMATIC"

const decrypted = await kms.decrypt(
  new DecryptCommand({ CiphertextBlob: encrypted.CiphertextBlob }),
);
console.log(Buffer.from(decrypted.Plaintext ?? []).toString("utf8")); // "hunter2"
