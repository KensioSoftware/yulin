import {
  BatchGetSecretValueCommand,
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimSdk } from "../../../sdk/index.js";
import { SimAws } from "../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";

import {
  ownerAccountId,
  readerAccountId,
  readerSimAws,
  regionName,
  sharedSecret,
} from "../../../../test/secretsmanager/shared-secret-fixture.js";

describe("Finding the Account that owns a secret", () => {
  it("sends a request with no caller as the requesting Account", async () => {
    // Given a secret shared with another Account.
    const simAws = readerSimAws();
    const { client, secretArn } = await sharedSecret(simAws);

    // When it is read with no Role in play.
    const read = await client.send(
      new GetSecretValueCommand({ SecretId: secretArn }),
    );

    // Then the requesting Account's root is let in.
    assertIdentical(read.SecretString, "hunter2");
  });

  it("sends a request as the simulation's default caller", async () => {
    // Given a simulation whose default caller may do nothing.
    const simAws = new SimAws({
      defaultAccountId: readerAccountId,
      defaultRegionName: regionName,
      defaultCaller: {
        kind: "arn",
        arn: `arn:aws:iam::${readerAccountId}:role/Nobody`,
      },
    });
    const { client, secretArn } = await simAws.runAs(
      simAws.account(ownerAccountId).rootPrincipal,
      async () => sharedSecret(simAws),
    );

    // When a shared secret is read with no other caller in play.
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetSecretValueCommand({ SecretId: secretArn })),
    );

    // Then the default caller is the one refused.
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("looks no further than the client's Region", async () => {
    // Given a shared secret.
    const simAws = readerSimAws();
    const { secretArn } = await sharedSecret(simAws);
    const client = new SecretsManagerClient({ region: "us-east-1" });
    new SimSdk({ simAws }).intercept(client);

    // When a client in another Region reads it by ARN.
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetSecretValueCommand({ SecretId: secretArn })),
    );

    // Then it is not found.
    assertIdentical(error.name, "ResourceNotFoundException");
  });

  it("does not reach across Accounts in a batch", async () => {
    // Given a shared secret.
    const simAws = readerSimAws();
    const { client, secretArn } = await sharedSecret(simAws);

    // When it is asked for in a batch.
    const batch = await client.send(
      new BatchGetSecretValueCommand({ SecretIdList: [secretArn] }),
    );

    // Then the batch looks in the caller's Account, and does not find it.
    assertIdentical(
      batch.Errors?.at(0)?.ErrorCode,
      "ResourceNotFoundException",
    );
  });
});
