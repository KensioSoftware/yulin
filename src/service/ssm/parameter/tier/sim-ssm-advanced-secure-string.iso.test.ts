import { CreateKeyCommand } from "@aws-sdk/client-kms";
import { GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertNotEqual,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimKmsAccessDeniedException } from "../../../kms/error/sim-kms.error.js";

describe("SSM advanced SecureString parameters", () => {
  const name = "/myapp/api-key";

  async function customerKeyArn(simAws: SimAws): Promise<string> {
    const key = await simAws.kms().createKey(new CreateKeyCommand({}));
    assertNonNullable(key.KeyMetadata?.Arn);

    return key.KeyMetadata.Arn;
  }

  async function callerAllowed(
    simAws: SimAws,
    ...actions: string[]
  ): Promise<SimAwsCaller> {
    const role = await simIamRoleWithPolicyFactory.make({ actions }, simAws);

    return { kind: "arn", arn: role.Arn };
  }

  async function putAdvanced(
    simAws: SimAws,
    keyId: string,
    caller?: SimAwsCaller,
  ): Promise<void> {
    await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name: name,
        Type: "SecureString",
        Tier: "Advanced",
        Value: "ключ 🔑",
        KeyId: keyId,
      }),
      caller === undefined ? {} : { caller },
    );
  }

  it("keeps the value encrypted until it is decrypted", async () => {
    // Given an advanced SecureString parameter.
    const simAws = new SimAws();
    await putAdvanced(simAws, await customerKeyArn(simAws));

    // When it is read with and without decryption.
    const stored = await simAws
      .ssm()
      .getParameter(new GetParameterCommand({ Name: name }));
    const decrypted = await simAws
      .ssm()
      .getParameter(
        new GetParameterCommand({ Name: name, WithDecryption: true }),
      );

    // Then only the decrypted read returns the plaintext.
    assertNotEqual(stored.Parameter?.Value, "ключ 🔑");
    assertIdentical(decrypted.Parameter?.Value, "ключ 🔑");
  });

  it("needs kms:GenerateDataKey to write", async () => {
    // Given one Role with the permission a standard write needs, and one with
    // the permission an advanced write needs.
    const simAws = new SimAws();
    const keyId = await customerKeyArn(simAws);
    const encrypts = await callerAllowed(
      simAws,
      "ssm:PutParameter",
      "kms:Encrypt",
    );

    // When the first writes an advanced parameter.
    const error = await assertThrowsErrorAsync(async () =>
      putAdvanced(simAws, keyId, encrypts),
    );

    // Then it is denied, and the permission envelope encryption uses is
    // enough on its own.
    assertInstanceOf(error, SimKmsAccessDeniedException);

    const other = new SimAws();
    await putAdvanced(
      other,
      await customerKeyArn(other),
      await callerAllowed(other, "ssm:PutParameter", "kms:GenerateDataKey"),
    );
    assertNonNullable(other.ssm().findParameter(name));
  });

  it("needs kms:Decrypt to read", async () => {
    // Given an advanced parameter and a Role with no key permissions.
    const simAws = new SimAws();
    await putAdvanced(simAws, await customerKeyArn(simAws));
    const caller = await callerAllowed(simAws, "ssm:GetParameter");

    // When it reads the value decrypted.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .getParameter(
          new GetParameterCommand({ Name: name, WithDecryption: true }),
          { caller },
        ),
    );

    // Then KMS denies it.
    assertInstanceOf(error, SimKmsAccessDeniedException);
  });
});
