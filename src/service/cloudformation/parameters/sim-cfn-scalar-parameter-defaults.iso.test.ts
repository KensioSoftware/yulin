import { assertArrayEquals, assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValue } from "../template/value/sim-cfn-template-value.js";
import type { SimCfnParameterDefinition } from "./sim-cfn-parameters.type.js";

/**
 * Deploy a template whose one Resource reads the Parameter `Setting` through a
 * Ref, an Fn::Sub and a condition, and read back what each resolved to.
 *
 * The condition holds where the Parameter equals the `expected` string.
 */
async function resolvedSetting(
  parameter: SimCfnParameterDefinition,
  expected: string,
  supplied?: string,
): Promise<Record<string, SimCfnTemplateValue | undefined>> {
  const stack = await new SimAws().cloudFormation().deployTemplate({
    stackName: "scalar-default-stack",
    template: {
      Parameters: { Setting: parameter },
      Conditions: {
        IsExpected: { "Fn::Equals": [{ Ref: "Setting" }, expected] },
      },
      Resources: {
        Handle: {
          Type: "AWS::CloudFormation::WaitConditionHandle",
          Properties: {
            Ref: { Ref: "Setting" },
            Sub: { "Fn::Sub": `value-\${Setting}` },
            Condition: { "Fn::If": ["IsExpected", "matched", "unmatched"] },
          },
        },
      },
    },
    ...(supplied !== undefined && { parameters: { Setting: supplied } }),
  });

  return { ...stack.getResource("Handle")?.properties };
}

describe("CloudFormation scalar Parameter defaults", () => {
  it.each([
    { type: "Number", value: 5, expected: "5" },
    { type: "Number", value: 0, expected: "0" },
    { type: "Number", value: -1.5, expected: "-1.5" },
    { type: "String", value: 80, expected: "80" },
    { type: "String", value: true, expected: "true" },
    { type: "String", value: false, expected: "false" },
  ])(
    "resolves a $type Default of $value as a string",
    async ({ type, value, expected }) => {
      // Given a Parameter with an unquoted Default.
      // When a stack is deployed with no value supplied for it.
      const resolved = await resolvedSetting(
        { Type: type, Default: value },
        expected,
      );

      // Then a Ref, an Fn::Sub and a condition all read the string form.
      assertIdentical(resolved["Ref"], expected);
      assertIdentical(resolved["Sub"], `value-${expected}`);
      assertIdentical(resolved["Condition"], "matched");
    },
  );

  it("prefers a supplied value over a number Default", async () => {
    // Given a Number Parameter with a number Default.
    // When a stack is deployed with another value supplied for it.
    const resolved = await resolvedSetting(
      { Type: "Number", Default: 5 },
      "7",
      "7",
    );

    // Then the supplied value is the one read.
    assertIdentical(resolved["Ref"], "7");
    assertIdentical(resolved["Condition"], "matched");
  });

  it("reads a number Default of a list Parameter as a list of one", async () => {
    // Given a List<Number> Parameter with a single number as its Default.
    const stack = await new SimAws().cloudFormation().deployTemplate({
      stackName: "number-list-default-stack",
      template: {
        Parameters: { Ports: { Type: "List<Number>", Default: 80 } },
        Resources: {
          Handle: {
            Type: "AWS::CloudFormation::WaitConditionHandle",
            // When a property is set to a Ref to it.
            Properties: { Resolved: { Ref: "Ports" } },
          },
        },
      },
    });

    // Then the property holds a list with that number as a string.
    assertArrayEquals(stack.getResource("Handle")?.properties["Resolved"], [
      "80",
    ]);
  });
});
