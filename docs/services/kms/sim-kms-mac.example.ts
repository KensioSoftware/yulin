/**
 * Generating and verifying a MAC with a simulated HMAC KMS key.
 */

import {
  CreateKeyCommand,
  GenerateMacCommand,
  VerifyMacCommand,
} from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsInvalidMacException } from "@kensio/yulin/kms";

const simAws = new SimAws();
const kms = simAws.kms();

const created = await kms.createKey(
  new CreateKeyCommand({
    KeySpec: "HMAC_256",
    KeyUsage: "GENERATE_VERIFY_MAC",
  }),
);
const KeyId = created.KeyMetadata?.KeyId;

const generated = await kms.generateMac(
  new GenerateMacCommand({
    KeyId,
    Message: Buffer.from("order-1234", "utf8"),
    MacAlgorithm: "HMAC_SHA_256",
  }),
);

try {
  await kms.verifyMac(
    new VerifyMacCommand({
      KeyId,
      Message: Buffer.from("order-9999", "utf8"),
      Mac: generated.Mac,
      MacAlgorithm: "HMAC_SHA_256",
    }),
  );
} catch (error) {
  // A MAC over another message fails the request.
  console.log(error instanceof SimKmsInvalidMacException); // true
}
