import { GetRandomPasswordCommand } from "@aws-sdk/client-secrets-manager";
import {
  assertInstanceOf,
  assertStringLength,
  assertStringMatches,
  assertThrowsErrorAsync,
  assertTypeString,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";

describe("Secrets Manager GetRandomPassword", () => {
  it("generates 32 characters by default", async () => {
    // Given a simulated AWS.
    const secretsManager = new SimAws().secretsManager();

    // When a password is asked for with no options.
    const { RandomPassword: password } = await secretsManager.getRandomPassword(
      {},
    );

    // Then it has the default length.
    assertTypeString(password);
    assertStringLength(password, 32);
  });

  it("follows the options it is given", async () => {
    // Given a simulated AWS.
    const secretsManager = new SimAws().secretsManager();

    // When a password is asked for with some characters ruled out.
    const { RandomPassword: password } = await secretsManager.getRandomPassword(
      new GetRandomPasswordCommand({
        PasswordLength: 40,
        ExcludePunctuation: true,
        ExcludeUppercase: true,
        ExcludeCharacters: "l1o0",
      }),
    );

    // Then none of them are in it.
    assertTypeString(password);
    assertStringMatches(password, /^[2-9a-km-np-z]{40}$/u);
  });

  it("refuses a length outside the allowed range", async () => {
    // Given a simulated AWS.
    const secretsManager = new SimAws().secretsManager();

    // When a password longer than Secrets Manager makes is asked for.
    const error = await assertThrowsErrorAsync(async () =>
      secretsManager.getRandomPassword(
        new GetRandomPasswordCommand({ PasswordLength: 4097 }),
      ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
  });

  it("is an action of its own", async () => {
    // Given a Role that may read secrets.
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["secretsmanager:GetSecretValue"] },
      simAws,
    );

    // When it asks for a password.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .secretsManager()
        .getRandomPassword(new GetRandomPasswordCommand({}), {
          caller: { kind: "arn", arn: role.Arn },
        }),
    );

    // Then it is denied.
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
