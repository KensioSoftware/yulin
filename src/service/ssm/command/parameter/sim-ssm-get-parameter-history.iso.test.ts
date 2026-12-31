import {
  GetParameterHistoryCommand,
  LabelParameterVersionCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertNotEqual,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimSsmParameterMaxVersionLimitExceeded } from "../../error/sim-ssm-version.error.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import { simSsmParameterFactory } from "../../parameter/sim-ssm-parameter.factory.js";

describe("SSM GetParameterHistory", () => {
  const name = "/myapp/db-host";

  async function simAwsWithVersions(count: number): Promise<SimAws> {
    const simAws = new SimAws();

    for (let version = 1; version <= count; version += 1) {
      // Each write numbers the version after the one before it.
      // oxlint-disable-next-line no-await-in-loop
      await simSsmParameterFactory.make(
        { Value: `value ${String(version)}`, Overwrite: true },
        simAws,
      );
    }

    return simAws;
  }

  it("lists every version with its value and labels, oldest first", async () => {
    // Given a parameter written three times, with the second labelled.
    const simAws = await simAwsWithVersions(3);
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 2,
        Labels: ["release"],
      }),
    );

    // When its history is read in pages of two.
    const first = await simAws
      .ssm()
      .getParameterHistory(
        new GetParameterHistoryCommand({ Name: name, MaxResults: 2 }),
      );
    const second = await simAws.ssm().getParameterHistory(
      new GetParameterHistoryCommand({
        Name: name,
        MaxResults: 2,
        NextToken: first.NextToken,
      }),
    );

    // Then the versions come back in the order they were written.
    const versions = [
      ...(first.Parameters ?? []),
      ...(second.Parameters ?? []),
    ];
    assertArrayEquals(
      versions.map((version) => version.Value),
      ["value 1", "value 2", "value 3"],
    );
    assertArrayEquals(
      versions.map((version) => version.Version),
      [1, 2, 3],
    );
    assertArrayEquals(versions[1]?.Labels, ["release"]);
    assertIdentical(versions[1].Tier, "Standard");
  });

  it("decrypts a SecureString history when asked to", async () => {
    // Given a SecureString parameter.
    const simAws = new SimAws();
    const parameter = await simSsmParameterFactory.make(
      { Type: "SecureString", Value: "hunter2" },
      simAws,
    );
    assertNonNullable(parameter);

    // When its history is read by ARN, with and without decryption.
    const encrypted = await simAws
      .ssm()
      .getParameterHistory(
        new GetParameterHistoryCommand({ Name: parameter.arn.value }),
      );
    const decrypted = await simAws.ssm().getParameterHistory(
      new GetParameterHistoryCommand({
        Name: parameter.arn.value,
        WithDecryption: true,
      }),
    );

    // Then only the second carries the plaintext.
    assertNotEqual(encrypted.Parameters?.[0]?.Value, "hunter2");
    assertIdentical(decrypted.Parameters?.[0]?.Value, "hunter2");
  });

  it("keeps the latest hundred versions", async () => {
    // Given a parameter written a hundred times.
    const simAws = await simAwsWithVersions(100);

    // When it is written once more.
    await simSsmParameterFactory.make(
      { Value: "value 101", Overwrite: true },
      simAws,
    );

    // Then the first version is gone.
    const history = await simAws
      .ssm()
      .getParameterHistory(new GetParameterHistoryCommand({ Name: name }));
    assertIdentical(history.Parameters?.[0]?.Version, 2);
  });

  it("refuses a write that would drop a labelled version", async () => {
    // Given a parameter at the version limit, with its oldest labelled.
    const simAws = await simAwsWithVersions(100);
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // When it is written once more.
    const error = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make(
        { Value: "value 101", Overwrite: true },
        simAws,
      ),
    );

    // Then the write is refused and the current version is unchanged.
    assertInstanceOf(error, SimSsmParameterMaxVersionLimitExceeded);
    assertIdentical(
      simAws.ssm().findParameter(name)?.currentVersion.version,
      100,
    );
  });

  it("requires a parameter name", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a history is asked for with no name.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().getParameterHistory({ input: {} }),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSsmValidationException);
  });

  it("authorizes as an action of its own", async () => {
    // Given a Role that may read the parameter and not its history.
    const simAws = await simAwsWithVersions(1);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ssm:GetParameter"] },
      simAws,
    );

    // When it reads the history.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .getParameterHistory(new GetParameterHistoryCommand({ Name: name }), {
          caller: { kind: "arn", arn: role.Arn },
        }),
    );

    // Then IAM denies it.
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
