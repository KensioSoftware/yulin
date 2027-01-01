import {
  GetParametersByPathCommand,
  LabelParameterVersionCommand,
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
} from "../../error/sim-ssm-query.error.js";
import { simSsmParameterFactory } from "../../parameter/sim-ssm-parameter.factory.js";

describe("SSM GetParametersByPath filters", () => {
  async function valuesMatching(
    simAws: SimAws,
    filter: ParameterStringFilter,
  ): Promise<readonly (string | undefined)[]> {
    const listed = await simAws.ssm().getParametersByPath(
      new GetParametersByPathCommand({
        Path: "/myapp",
        ParameterFilters: [filter],
      }),
    );

    return listed.Parameters?.map((parameter) => parameter.Value) ?? [];
  }

  it("filters by type", async () => {
    // Given a String and a StringList under one path.
    const simAws = new SimAws();
    await simSsmParameterFactory.make(
      { Name: "/myapp/host", Value: "one" },
      simAws,
    );
    await simSsmParameterFactory.make(
      { Name: "/myapp/hosts", Type: "StringList", Value: "one,two" },
      simAws,
    );

    // When the path is listed for lists alone.
    const values = await valuesMatching(simAws, {
      Key: "Type",
      Values: ["StringList"],
    });

    // Then the String is left out.
    assertArrayEquals(values, ["one,two"]);
  });

  it("lists the version holding a label", async () => {
    // Given a parameter whose older version is labelled, and one with none.
    const simAws = new SimAws();
    await simSsmParameterFactory.make(
      { Name: "/myapp/host", Value: "one" },
      simAws,
    );
    await simSsmParameterFactory.make(
      { Name: "/myapp/host", Value: "two", Overwrite: true },
      simAws,
    );
    await simSsmParameterFactory.make({ Name: "/myapp/port" }, simAws);
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: "/myapp/host",
        ParameterVersion: 1,
        Labels: ["release"],
      }),
    );

    // When the path is listed by label.
    const values = await valuesMatching(simAws, {
      Key: "Label",
      Values: ["release"],
    });

    // Then the labelled version is what comes back.
    assertArrayEquals(values, ["one"]);
  });

  it("refuses the keys and options DescribeParameters alone takes", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a path listing filters by name, and by part of a label.
    const name = await assertThrowsErrorAsync(async () =>
      valuesMatching(simAws, { Key: "Name", Values: ["/myapp/host"] }),
    );
    const label = await assertThrowsErrorAsync(async () =>
      valuesMatching(simAws, {
        Key: "Label",
        Option: "BeginsWith",
        Values: ["rel"],
      }),
    );
    const noKey = await assertThrowsErrorAsync(async () =>
      simAws.ssm().getParametersByPath({
        input: { Path: "/myapp", ParameterFilters: [{}] },
      }),
    );

    // Then each is refused.
    assertInstanceOf(name, SimSsmInvalidFilterKey);
    assertInstanceOf(label, SimSsmInvalidFilterOption);
    assertInstanceOf(noKey, SimSsmInvalidFilterKey);
  });
});
