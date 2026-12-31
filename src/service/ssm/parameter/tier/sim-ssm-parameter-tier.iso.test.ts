import {
  DescribeParametersCommand,
  PutParameterCommand,
  type PutParameterCommandInput,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";

describe("SSM parameter tiers", () => {
  const largeValue = "x".repeat(4097);

  async function putTier(
    simAws: SimAws,
    options: Partial<PutParameterCommandInput>,
  ): Promise<string | undefined> {
    const put = await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name: "/myapp/config",
        Type: "String",
        Value: "small",
        ...options,
      }),
    );

    return put.Tier;
  }

  it("holds a value of up to 8 KB in the advanced tier", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a value too big for the standard tier asks for the advanced one.
    const tier = await putTier(simAws, { Tier: "Advanced", Value: largeValue });

    // Then it is stored, and every shape reports the tier.
    assertIdentical(tier, "Advanced");
    const described = await simAws
      .ssm()
      .describeParameters(new DescribeParametersCommand({}));
    assertIdentical(described.Parameters?.[0]?.Tier, "Advanced");

    // And a value past 8 KB is refused.
    const error = await assertThrowsErrorAsync(async () =>
      putTier(simAws, { Overwrite: true, Value: "x".repeat(8193) }),
    );
    assertStringIncludes(error.message, "8192 characters");
  });

  it("keeps an advanced parameter advanced", async () => {
    // Given an advanced parameter.
    const simAws = new SimAws();
    await putTier(simAws, { Tier: "Advanced" });

    // When it is overwritten with no tier, and then asked to go back.
    const unnamed = await putTier(simAws, { Overwrite: true });
    const error = await assertThrowsErrorAsync(async () =>
      putTier(simAws, { Overwrite: true, Tier: "Standard" }),
    );

    // Then it stays advanced.
    assertIdentical(unnamed, "Advanced");
    assertInstanceOf(error, SimSsmValidationException);
    assertStringIncludes(error.message, "can't downgrade");
  });

  it("lets intelligent tiering pick by what the parameter needs", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When one parameter is written small, large, and small again.
    const small = await putTier(simAws, { Tier: "Intelligent-Tiering" });
    const large = await putTier(simAws, {
      Tier: "Intelligent-Tiering",
      Overwrite: true,
      Value: largeValue,
    });
    const smallAgain = await putTier(simAws, {
      Tier: "Intelligent-Tiering",
      Overwrite: true,
    });

    // Then it moves up a tier when it has to, and stays there.
    assertIdentical(small, "Standard");
    assertIdentical(large, "Advanced");
    assertIdentical(smallAgain, "Advanced");
  });

  it("refuses a tier Parameter Store does not have", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When an unknown tier is asked for.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().putParameter({
        input: {
          Name: "/myapp/config",
          Type: "String",
          Value: "small",
          Tier: "Premium",
        },
      }),
    );

    // Then it is refused.
    assertStringIncludes(error.message, "Tier 'Premium'");
  });

  it("keeps the advanced tier across overlapping writes", async () => {
    // Given a standard parameter.
    const simAws = new SimAws();
    await putTier(simAws, {});

    // When one write asks for the advanced tier while another names none.
    const tiers = await Promise.all([
      putTier(simAws, { Overwrite: true, Tier: "Advanced" }),
      putTier(simAws, { Overwrite: true, Value: "other" }),
    ]);

    // Then the later one is written on top of the earlier.
    assertArrayEquals(tiers, ["Advanced", "Advanced"]);
    const parameter = simAws.ssm().findParameter("/myapp/config");
    assertIdentical(parameter?.currentVersion.tier, "Advanced");
    assertIdentical(parameter.currentVersion.version, 3);
  });
});
