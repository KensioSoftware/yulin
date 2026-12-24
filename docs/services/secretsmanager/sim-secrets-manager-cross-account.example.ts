/**
 * Reading a simulated secret that belongs to another account.
 */

import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutResourcePolicyCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { SimSdk } from "@kensio/yulin/sdk";

const simAws = new SimAws({
  defaultAccountId: "111111111111",
  defaultRegionName: "eu-west-2",
});
const owner = simAws.account("222222222222").region("eu-west-2");

const key = await owner.kms().createKey(
  new CreateKeyCommand({
    Policy: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: ["222222222222", "111111111111"] },
        Action: "kms:*",
        Resource: "*",
      },
    }),
  }),
);

const secret = await owner.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "shared/api-key",
    SecretString: "hunter2",
    KmsKeyId: key.KeyMetadata?.Arn,
  }),
);

await owner.secretsManager().putResourcePolicy(
  new PutResourcePolicyCommand({
    SecretId: secret.ARN,
    ResourcePolicy: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { AWS: "111111111111" },
        Action: "secretsmanager:GetSecretValue",
        Resource: "*",
      },
    }),
  }),
);

// The client belongs to the simulation's default account.
const client = new SecretsManagerClient({ region: "eu-west-2" });
using simSdk = new SimSdk({ simAws });
simSdk.intercept(client);

const read = await client.send(
  new GetSecretValueCommand({ SecretId: secret.ARN }),
);

console.log(read.SecretString); // "hunter2"
