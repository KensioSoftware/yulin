import {
  GetParameterCommand,
  LabelParameterVersionCommand,
  UnlabelParameterVersionCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimSsmParameterVersionLabelLimitExceeded } from "../../error/sim-ssm-version.error.js";
import {
  SimSsmParameterVersionNotFound,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";
import { simSsmParameterFactory } from "../../parameter/sim-ssm-parameter.factory.js";

describe("SSM parameter labels", () => {
  const name = "/myapp/db-host";

  /**
   * A parameter whose first two versions hold `one` and `two`.
   */
  async function simAwsWithTwoVersions(): Promise<SimAws> {
    const simAws = new SimAws();
    await simSsmParameterFactory.make({ Value: "one" }, simAws);
    await simSsmParameterFactory.make(
      { Value: "two", Overwrite: true },
      simAws,
    );

    return simAws;
  }

  async function labelledValue(
    simAws: SimAws,
    label: string,
  ): Promise<string | undefined> {
    const read = await simAws
      .ssm()
      .getParameter(new GetParameterCommand({ Name: `${name}:${label}` }));

    return read.Parameter?.Value;
  }

  it("reads the version a label is attached to", async () => {
    // Given a parameter with two versions.
    const simAws = await simAwsWithTwoVersions();

    // When the older one is labelled.
    const labelled = await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // Then a read by that label returns the older value.
    assertIdentical(labelled.ParameterVersion, 1);
    assertArrayEmpty(labelled.InvalidLabels ?? []);
    assertIdentical(await labelledValue(simAws, "release"), "one");
  });

  it("moves a label to the latest version when none is named", async () => {
    // Given a label on the first version.
    const simAws = await simAwsWithTwoVersions();
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // When the same label is attached with no version named.
    const moved = await simAws
      .ssm()
      .labelParameterVersion(
        new LabelParameterVersionCommand({ Name: name, Labels: ["release"] }),
      );

    // Then it points at the latest version alone.
    assertIdentical(moved.ParameterVersion, 2);
    assertIdentical(await labelledValue(simAws, "release"), "two");
  });

  it("reports the labels that break the naming rules", async () => {
    // Given a parameter.
    const simAws = await simAwsWithTwoVersions();

    // When good and bad labels are attached together.
    const labelled = await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        Labels: ["1st", "aws-release", "SSM.release", "a b", "v1.0_rc-1"],
      }),
    );

    // Then the request succeeds, and the good one is attached.
    assertArrayEquals(labelled.InvalidLabels, [
      "1st",
      "aws-release",
      "SSM.release",
      "a b",
    ]);
    assertIdentical(await labelledValue(simAws, "v1.0_rc-1"), "two");
  });

  it("holds ten labels on one version", async () => {
    // Given a version with ten labels.
    const simAws = await simAwsWithTwoVersions();
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        Labels: Array.from({ length: 10 }, (_, index) => `l${String(index)}`),
      }),
    );

    // When an eleventh is attached.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .labelParameterVersion(
          new LabelParameterVersionCommand({ Name: name, Labels: ["extra"] }),
        ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSsmParameterVersionLabelLimitExceeded);
  });

  it("takes a label off the version holding it", async () => {
    // Given a label on the first version.
    const simAws = await simAwsWithTwoVersions();
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // When it is taken off the wrong version, and then off the right one.
    const wrong = await simAws.ssm().unlabelParameterVersion(
      new UnlabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 2,
        Labels: ["release"],
      }),
    );
    const right = await simAws.ssm().unlabelParameterVersion(
      new UnlabelParameterVersionCommand({
        Name: name,
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // Then only the second request removed it, and nothing answers to it.
    assertArrayEquals(wrong.InvalidLabels, ["release"]);
    assertArrayEmpty(wrong.RemovedLabels ?? []);
    assertArrayEquals(right.RemovedLabels, ["release"]);
    assertInstanceOf(
      await assertThrowsErrorAsync(async () =>
        labelledValue(simAws, "release"),
      ),
      SimSsmParameterVersionNotFound,
    );
  });

  it("refuses requests with no name, no version or unusable labels", async () => {
    // Given a parameter.
    const simAws = await simAwsWithTwoVersions();
    const ssm = simAws.ssm();

    // When requests leave out what each command needs.
    const errors = await Promise.all(
      [
        async () =>
          ssm.labelParameterVersion({ input: { Labels: ["release"] } }),
        async () => ssm.labelParameterVersion({ input: { Name: name } }),
        async () =>
          ssm.labelParameterVersion({
            input: { Name: name, Labels: ["x".repeat(101)] },
          }),
        async () =>
          ssm.unlabelParameterVersion({
            input: { Name: name, Labels: ["release"] },
          }),
      ].map(async (request) => assertThrowsErrorAsync(request)),
    );

    // Then each is refused.
    for (const error of errors) {
      assertInstanceOf(error, SimSsmValidationException);
    }
  });

  it("authorizes labelling as an action of its own", async () => {
    // Given a Role that may write parameters and not label them.
    const simAws = await simAwsWithTwoVersions();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ssm:PutParameter"] },
      simAws,
    );

    // When it labels a version.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .labelParameterVersion(
          new LabelParameterVersionCommand({ Name: name, Labels: ["release"] }),
          { caller: { kind: "arn", arn: role.Arn } },
        ),
    );

    // Then IAM denies the labelling action.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "ssm:LabelParameterVersion");
  });

  it("counts a repeated label towards the ten a request may name", async () => {
    // Given a parameter.
    const simAws = await simAwsWithTwoVersions();

    // When a request names one label eleven times.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().labelParameterVersion(
        new LabelParameterVersionCommand({
          Name: name,
          Labels: Array.from({ length: 11 }, () => "release"),
        }),
      ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSsmValidationException);
  });
});
