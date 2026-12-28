/**
 * Limiting a Role to one tenant's ciphertexts by encryption context.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateKeyCommand, EncryptCommand } from "@aws-sdk/client-kms";

import { SimAws } from "@kensio/yulin";
import { SimKmsAccessDeniedException } from "@kensio/yulin/kms";

const simAws = new SimAws();

const { Role } = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "AcmeEncrypter",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${simAws.defaultAccountId}:root` },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "AcmeEncrypter",
    PolicyName: "EncryptForAcme",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "kms:Encrypt",
        Resource: "*",
        Condition: {
          StringEquals: { "kms:EncryptionContext:tenant": "acme" },
        },
      },
    }),
  }),
);

const created = await simAws.kms().createKey(new CreateKeyCommand({}));

try {
  await simAws.kms().encrypt(
    new EncryptCommand({
      KeyId: created.KeyMetadata?.Arn,
      Plaintext: Buffer.from("hunter2", "utf8"),
      EncryptionContext: { tenant: "other" },
    }),
    { caller: { kind: "arn", arn: Role.Arn } },
  );
} catch (error) {
  console.log(error instanceof SimKmsAccessDeniedException); // true
}
