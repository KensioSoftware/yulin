import { GetAliasCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { twoVersionFunctionFactory } from "../../../../../test/lambda/two-version-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

describe("a weighted alias in a template", () => {
  async function deployAlias(properties: Record<string, SimCfnTemplateValue>) {
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "canary",
      template: {
        Resources: {
          LiveAlias: {
            Type: "AWS::Lambda::Alias",
            Properties: {
              FunctionName: functionName,
              Name: "live",
              FunctionVersion: "1",
              ...properties,
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();
    const alias = await simAws
      .lambda()
      .getAlias(
        new GetAliasCommand({ FunctionName: functionName, Name: "live" }),
      );

    return {
      alias,
      ignored: stack.ignoredProperties.map(({ path }) => path),
    };
  }

  it("deploys the weights its RoutingConfig lists", async () => {
    // Given a template giving a tenth of the traffic to version 2.
    // When it is deployed.
    const { alias, ignored } = await deployAlias({
      RoutingConfig: {
        AdditionalVersionWeights: [
          { FunctionVersion: "2", FunctionWeight: 0.1 },
        ],
      },
    });

    // Then the alias has the weight, and nothing was left out.
    assertObjectEquals(alias.RoutingConfig, {
      AdditionalVersionWeights: { "2": 0.1 },
    });
    assertArrayEmpty(ignored);
  });

  it.each<{ weights: SimCfnTemplateValue; why: string }>([
    { weights: "2", why: "is not a list" },
    { weights: ["2"], why: "has an entry with no weight" },
    {
      weights: [{ FunctionVersion: "2", FunctionWeight: 2 }],
      why: "has a weight above 1",
    },
    {
      weights: [{ FunctionVersion: "1", FunctionWeight: 0.1 }],
      why: "names the alias's own version",
    },
  ])("deploys without a RoutingConfig that $why", async ({ weights }) => {
    // Given a template with weights an alias cannot take.
    // When it is deployed.
    const { alias, ignored } = await deployAlias({
      RoutingConfig: { AdditionalVersionWeights: weights },
    });

    // Then the alias is at its own version, and the property is recorded.
    assertIdentical(alias.FunctionVersion, "1");
    assertUndefined(alias.RoutingConfig);
    assertObjectEquals(ignored, ["RoutingConfig"]);
  });

  it("records provisioned concurrency as ignored", async () => {
    // Given a template asking for provisioned concurrency.
    // When it is deployed.
    const { alias, ignored } = await deployAlias({
      ProvisionedConcurrencyConfig: { ProvisionedConcurrentExecutions: 5 },
    });

    // Then the alias is deployed and says what it left out.
    assertIdentical(alias.FunctionVersion, "1");
    assertObjectEquals(ignored, ["ProvisionedConcurrencyConfig"]);
  });
});
