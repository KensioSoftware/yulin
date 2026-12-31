import {
  DescribeParametersCommand,
  type ParameterStringFilter,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimSsmInvalidFilterKey,
  SimSsmInvalidFilterOption,
  SimSsmInvalidFilterValue,
} from "../../error/sim-ssm-query.error.js";
import { simSsmParameterFactory } from "../../parameter/sim-ssm-parameter.factory.js";

describe("SSM DescribeParameters filters", () => {
  /**
   * Four parameters that differ in depth, type, tier, data type and tags.
   */
  async function simAwsWithParameters(): Promise<SimAws> {
    const simAws = new SimAws();
    await simSsmParameterFactory.make(
      {
        Name: "/myapp/prod/db-host",
        Tags: [{ Key: "team", Value: "orders" }],
      },
      simAws,
    );
    await simSsmParameterFactory.make(
      {
        Name: "/myapp/prod/cache/port",
        Value: "6379",
        DataType: "integer",
        Tags: [{ Key: "team", Value: "platform" }],
      },
      simAws,
    );
    await simSsmParameterFactory.make(
      { Name: "/myapp/test/hosts", Type: "StringList", Tier: "Advanced" },
      simAws,
    );
    await simSsmParameterFactory.make(
      { Name: "api-key", Type: "SecureString" },
      simAws,
    );

    return simAws;
  }

  async function namesMatching(
    simAws: SimAws,
    ...filters: ParameterStringFilter[]
  ): Promise<readonly (string | undefined)[]> {
    const described = await simAws
      .ssm()
      .describeParameters(
        new DescribeParametersCommand({ ParameterFilters: filters }),
      );

    return described.Parameters?.map((parameter) => parameter.Name) ?? [];
  }

  it.for<[string, ParameterStringFilter, string[]]>([
    ["an exact name", { Key: "Name", Values: ["api-key"] }, ["api-key"]],
    [
      "the start of a name",
      { Key: "Name", Option: "BeginsWith", Values: ["/myapp/prod"] },
      ["/myapp/prod/cache/port", "/myapp/prod/db-host"],
    ],
    [
      "part of a name",
      { Key: "Name", Option: "Contains", Values: ["host"] },
      ["/myapp/prod/db-host", "/myapp/test/hosts"],
    ],
    [
      "any of several types",
      { Key: "Type", Values: ["StringList", "SecureString"] },
      ["/myapp/test/hosts", "api-key"],
    ],
    ["a key", { Key: "KeyId", Values: ["alias/aws/ssm"] }, ["api-key"]],
    ["a tier", { Key: "Tier", Values: ["Advanced"] }, ["/myapp/test/hosts"]],
    [
      "a data type",
      { Key: "DataType", Values: ["integer"] },
      ["/myapp/prod/cache/port"],
    ],
    [
      "one level of a path",
      { Key: "Path", Values: ["/myapp/prod"] },
      ["/myapp/prod/db-host"],
    ],
    [
      "a whole path",
      { Key: "Path", Option: "Recursive", Values: ["/myapp/prod"] },
      ["/myapp/prod/cache/port", "/myapp/prod/db-host"],
    ],
    [
      "a tag value",
      { Key: "tag:team", Values: ["orders"] },
      ["/myapp/prod/db-host"],
    ],
    [
      "a tag key alone",
      { Key: "tag:team" },
      ["/myapp/prod/cache/port", "/myapp/prod/db-host"],
    ],
  ])("filters by %s", async ([, filter, expected]) => {
    // Given parameters the filter tells apart.
    const simAws = await simAwsWithParameters();

    // When they are listed through it.
    const names = await namesMatching(simAws, filter);

    // Then only those matching any of its values come back.
    assertArrayEquals(names, expected);
  });

  it("lists what matches every filter", async () => {
    // Given parameters of which two are under one path.
    const simAws = await simAwsWithParameters();

    // When the path and a tag are filtered on together.
    const names = await namesMatching(
      simAws,
      { Key: "Path", Option: "Recursive", Values: ["/myapp"] },
      { Key: "tag:team", Values: ["platform"] },
    );

    // Then only the parameter matching both comes back.
    assertArrayEquals(names, ["/myapp/prod/cache/port"]);
  });

  it("refuses a key, option or value it does not take", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a filter names each.
    const label = await assertThrowsErrorAsync(async () =>
      namesMatching(simAws, { Key: "Label", Values: ["release"] }),
    );
    const noKey = await assertThrowsErrorAsync(async () =>
      simAws.ssm().describeParameters({ input: { ParameterFilters: [{}] } }),
    );
    const contains = await assertThrowsErrorAsync(async () =>
      namesMatching(simAws, {
        Key: "Type",
        Option: "Contains",
        Values: ["String"],
      }),
    );
    const noValues = await assertThrowsErrorAsync(async () =>
      namesMatching(simAws, { Key: "Type" }),
    );

    // Then each fails with the error naming what was wrong.
    assertInstanceOf(label, SimSsmInvalidFilterKey);
    assertInstanceOf(noKey, SimSsmInvalidFilterKey);
    assertInstanceOf(contains, SimSsmInvalidFilterOption);
    assertInstanceOf(noValues, SimSsmInvalidFilterValue);
  });

  it("checks the option of a tag filter naming no values", async () => {
    // Given parameters with tags.
    const simAws = await simAwsWithParameters();

    // When a tag filter asks for an option tags do not take.
    const error = await assertThrowsErrorAsync(async () =>
      namesMatching(simAws, { Key: "tag:team", Option: "Contains" }),
    );

    // Then the option is refused.
    assertInstanceOf(error, SimSsmInvalidFilterOption);
  });

  it("takes filter values of up to 1024 characters", async () => {
    // Given a parameter.
    const simAws = await simAwsWithParameters();

    // When a filter value is at the limit, and when one is past it.
    const names = await namesMatching(simAws, {
      Key: "Name",
      Values: ["x".repeat(1024)],
    });
    const error = await assertThrowsErrorAsync(async () =>
      namesMatching(simAws, { Key: "Name", Values: ["x".repeat(1025)] }),
    );

    // Then only the longer one is refused.
    assertArrayEquals(names, []);
    assertInstanceOf(error, SimSsmInvalidFilterValue);
  });
});
