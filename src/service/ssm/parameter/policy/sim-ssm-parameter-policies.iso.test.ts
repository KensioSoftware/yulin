import {
  DescribeParametersCommand,
  type ParameterInlinePolicy,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimSsmIncompatiblePolicyException,
  SimSsmInvalidPolicyAttributeException,
  SimSsmInvalidPolicyTypeException,
  SimSsmPoliciesLimitExceededException,
} from "../../error/sim-ssm-policy.error.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import { simSsmParameterFactory } from "../sim-ssm-parameter.factory.js";

describe("SSM parameter policies", () => {
  const name = "/myapp/db-host";

  const expiration = (timestamp: string): object => ({
    Type: "Expiration",
    Version: "1.0",
    Attributes: { Timestamp: timestamp },
  });
  const expirationNotice = {
    Type: "ExpirationNotification",
    Version: "1.0",
    Attributes: { Before: "15", Unit: "Days" },
  };
  const noChangeNotice = {
    Type: "NoChangeNotification",
    Version: "1.0",
    Attributes: { After: "36", Unit: "Hours" },
  };

  async function simAwsInMarch(): Promise<SimAws> {
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simAws.clock().setTo(new Date("2027-03-01T09:00:00.000Z"));

    return simAws;
  }

  async function putWithPolicies(
    simAws: SimAws,
    ...policies: object[]
  ): Promise<void> {
    await simSsmParameterFactory.make(
      {
        Tier: "Advanced",
        Overwrite: true,
        Policies: JSON.stringify(policies),
      },
      simAws,
    );
  }

  async function reportedPolicies(
    simAws: SimAws,
  ): Promise<readonly ParameterInlinePolicy[]> {
    const described = await simAws
      .ssm()
      .describeParameters(new DescribeParametersCommand({}));

    return described.Parameters?.[0]?.Policies ?? [];
  }

  async function policyActions(simAws: SimAws): Promise<readonly unknown[]> {
    await simAws.backgroundTasksComplete();

    return simAws
      .eventBridge()
      .eventsOn("default")
      .filter((event) => event.detailType === "Parameter Store Policy Action")
      .map((event) => event.detail["policy-type"]);
  }

  it("deletes a parameter when its expiration comes", async () => {
    // Given a parameter expiring in a month, with a notice 15 days before.
    const simAws = await simAwsInMarch();
    await putWithPolicies(
      simAws,
      expiration("2027-03-31T09:00:00.000Z"),
      expirationNotice,
    );

    // When simulated time reaches the notice.
    await simAws.clock().advanceBy({ days: 16 });

    // Then the notice went out, and the parameter is still there.
    assertArrayEquals(await policyActions(simAws), ["ExpirationNotification"]);
    const reported = await reportedPolicies(simAws);
    assertArrayEquals(
      reported.map((policy) => policy.PolicyStatus),
      ["Pending", "Finished"],
    );

    // And when time reaches the expiration, the parameter is deleted.
    await simAws.clock().advanceBy({ days: 15 });
    assertUndefined(simAws.ssm().findParameter(name));
    assertArrayEquals(await policyActions(simAws), [
      "ExpirationNotification",
      "Expiration",
    ]);
  });

  it("starts a no-change notice again on every write", async () => {
    // Given a parameter that reports 36 hours with no change.
    const simAws = await simAwsInMarch();
    await putWithPolicies(simAws, noChangeNotice);

    // When it is written again a day later, naming no policies.
    await simAws.clock().advanceBy({ hours: 24 });
    await simSsmParameterFactory.make({ Overwrite: true }, simAws);
    await simAws.clock().advanceBy({ hours: 24 });

    // Then the policy stayed with the parameter and has not acted yet.
    assertArrayEmpty(await policyActions(simAws));

    // And it acts 36 hours after the second write.
    await simAws.clock().advanceBy({ hours: 12 });
    assertArrayEquals(await policyActions(simAws), ["NoChangeNotification"]);
  });

  it("takes the policies off with an empty one", async () => {
    // Given a parameter with an expiration.
    const simAws = await simAwsInMarch();
    await putWithPolicies(simAws, expiration("2027-03-31T10:00:00+01:00"));

    // When it is written with an empty policy.
    await putWithPolicies(simAws, {});

    // Then it has none, and outlives the expiration it had.
    assertArrayEmpty(await reportedPolicies(simAws));
    await simAws.clock().advanceBy({ days: 60 });
    assertNonNullable(simAws.ssm().findParameter(name));
  });

  it("leaves a notice of an expiration that is not set alone", async () => {
    // Given a parameter with an expiration notice and no expiration.
    const simAws = await simAwsInMarch();
    await putWithPolicies(simAws, expirationNotice);

    // When a long time passes.
    await simAws.clock().advanceBy({ days: 60 });

    // Then the notice never goes out.
    assertArrayEmpty(await policyActions(simAws));
  });

  it("refuses policies on a standard parameter", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a standard parameter is given a policy.
    const error = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make(
        { Policies: JSON.stringify([noChangeNotice]) },
        simAws,
      ),
    );

    // Then it is refused.
    assertInstanceOf(error, SimSsmValidationException);
    assertStringIncludes(error.message, "advanced-parameter tier");
  });

  it("refuses policies it cannot read", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();
    const refusal = async (...policies: object[]): Promise<Error> =>
      assertThrowsErrorAsync(async () => putWithPolicies(simAws, ...policies));

    // When policies break each rule.
    // Then each fails with the error for that rule.
    assertInstanceOf(
      await refusal({ Type: "Archive" }),
      SimSsmInvalidPolicyTypeException,
    );
    assertInstanceOf(
      await refusal(expiration("next Tuesday")),
      SimSsmInvalidPolicyAttributeException,
    );
    assertInstanceOf(
      await refusal({
        Type: "NoChangeNotification",
        Attributes: { After: "2", Unit: "Weeks" },
      }),
      SimSsmInvalidPolicyAttributeException,
    );
    assertInstanceOf(
      await refusal(
        expiration("2027-03-31T09:00:00Z"),
        expiration("2027-04-30T09:00:00Z"),
      ),
      SimSsmIncompatiblePolicyException,
    );
    assertInstanceOf(
      await refusal(...Array.from({ length: 11 }, () => noChangeNotice)),
      SimSsmPoliciesLimitExceededException,
    );
    assertInstanceOf(
      await assertThrowsErrorAsync(async () =>
        simSsmParameterFactory.make(
          { Tier: "Advanced", Policies: "not json" },
          simAws,
        ),
      ),
      SimSsmValidationException,
    );
  });
});
