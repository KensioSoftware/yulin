import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  CreateSecretCommand,
  PutResourcePolicyCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { assertNonNullable } from "@kensio/smartass";
import { SimSdk } from "../../src/sdk/index.js";
import { SimAws } from "../../src/service/aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../src/service/iam/policy/sim-iam-policy-document.factory.js";

/**
 * The two Accounts of a cross-account test.
 */
export const readerAccountId = "111111111111";
export const ownerAccountId = "222222222222";
export const regionName = "eu-west-2";

export interface SharedSecret {
  readonly client: SecretsManagerClient;
  readonly secretArn: string;
}

/**
 * A secret in one Account, under a key and a policy that admit another
 * Account, and an SDK client for that other Account to read it with.
 */
export async function sharedSecret(
  simAws: SimAws,
  shared = true,
): Promise<SharedSecret> {
  const owner = simAws.account(ownerAccountId).region(regionName);
  const admitted = {
    AWS: [ownerAccountId, ...(shared ? [readerAccountId] : [])],
  };
  const key = await owner.kms().createKey(
    new CreateKeyCommand({
      Policy: simIamPolicyDocumentFactory.make({
        Statement: { Principal: admitted, Action: "kms:*", Resource: "*" },
      }),
    }),
  );
  const created = await owner.secretsManager().createSecret(
    new CreateSecretCommand({
      Name: "shared/login",
      SecretString: "hunter2",
      KmsKeyId: key.KeyMetadata?.Arn,
    }),
  );
  assertNonNullable(created.ARN);

  if (shared) {
    await owner.secretsManager().putResourcePolicy(
      new PutResourcePolicyCommand({
        SecretId: created.ARN,
        ResourcePolicy: simIamPolicyDocumentFactory.make({
          Statement: {
            Principal: { AWS: readerAccountId },
            Action: "secretsmanager:GetSecretValue",
            Resource: "*",
          },
        }),
      }),
    );
  }

  const client = new SecretsManagerClient({ region: regionName });
  new SimSdk({ simAws }).intercept(client);

  return { client, secretArn: created.ARN };
}

/**
 * A simulation whose default Account is the reader.
 */
export function readerSimAws(): SimAws {
  return new SimAws({
    defaultAccountId: readerAccountId,
    defaultRegionName: regionName,
  });
}
