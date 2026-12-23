import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";

import {
  readerSimAws,
  sharedSecret,
} from "../../../../test/secretsmanager/shared-secret-fixture.js";

describe("Reading a secret another Account owns", () => {
  it("allows a Role both Accounts allow", async () => {
    // Given a secret shared with another Account, and a Role there allowed to
    // read secrets and decrypt.
    const simAws = readerSimAws();
    const { client, secretArn } = await sharedSecret(simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["secretsmanager:GetSecretValue", "kms:Decrypt"] },
      simAws,
    );

    // When the Role reads it by ARN.
    const read = await simAws.runAs({ kind: "arn", arn: role.Arn }, async () =>
      client.send(new GetSecretValueCommand({ SecretId: secretArn })),
    );

    // Then it gets the value.
    assertIdentical(read.SecretString, "hunter2");
  });

  it("denies a Role its own Account does not allow", async () => {
    // Given the same secret, and a Role with no permission to read it.
    const simAws = readerSimAws();
    const { client, secretArn } = await sharedSecret(simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["s3:GetObject"] },
      simAws,
    );

    // When the Role reads it by ARN.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.runAs({ kind: "arn", arn: role.Arn }, async () =>
        client.send(new GetSecretValueCommand({ SecretId: secretArn })),
      ),
    );

    // Then the owner's policy is not enough on its own.
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("denies an Account the secret is not shared with", async () => {
    // Given a secret with no resource policy.
    const simAws = readerSimAws();
    const { client, secretArn } = await sharedSecret(simAws, false);

    // When another Account's root reads it by ARN.
    const error = await assertThrowsErrorAsync(async () =>
      client.send(new GetSecretValueCommand({ SecretId: secretArn })),
    );

    // Then it is denied.
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
