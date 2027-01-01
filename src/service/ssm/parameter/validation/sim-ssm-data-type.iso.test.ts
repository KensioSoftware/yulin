import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import { simSsmParameterFactory } from "../sim-ssm-parameter.factory.js";
import { simSsmDataTypes } from "./sim-ssm-data-type.js";

describe("SSM parameter data types", () => {
  const deep = `${"[".repeat(65)}${"]".repeat(65)}`;

  it.for<[string, string[], string[]]>([
    ["text", ["anything at all"], []],
    ["aws:region", ["eu-west-2"], ["eu-west-99"]],
    ["aws:account:id", ["111111111111"], ["11111"]],
    ["boolean", ["true", "FALSE", "0"], ["yes", "tRuE"]],
    ["integer", ["0", "-5", "2147483647"], ["007", "+1", "1.0", "2147483648"]],
    ["float", ["1.5", "-2", "0.0", "1e3"], ["1e999", "1e-999", "abc", "NaN"]],
    ["binary", ["1010"], ["102"]],
    ["hostname", ["db.internal", "db"], ["10.0.0.1", "-db", "db_host"]],
    [
      "email",
      ["orders+test@example.com"],
      ["orders", "orders@localhost", ".orders@example.com"],
    ],
    ["ipv4-address", ["10.0.0.1"], ["10.0.0.256"]],
    ["ipv6-address", ["2001:db8::1"], ["fe80::1%eth0", "10.0.0.1"]],
    [
      "url",
      ["https://example.com/a?b=c"],
      ["example.com", "https://user:pass@example.com", "https://a b"],
    ],
    [
      "json",
      ['{"a":{"b":1},"c":[{"b":"x:y"}]}', "[1]"],
      ['"text"', "{", '{"a":1,"a":2}', String.raw`{"a":1,"\u0061":2}`, deep],
    ],
    [
      "jsonc",
      ['{"a":"http://example.com"} // where\n', "/* list */ [1]"],
      ["// nothing", '{"a":1,/* again */"a":2}'],
    ],
  ])("validates %s", ([name, accepted, refused]) => {
    // Given the data type.
    const dataType = simSsmDataTypes.get(name);

    // When values are held against it.
    // Then it accepts and refuses what the AWS documentation says it does.
    for (const value of accepted) {
      assertTrue(dataType?.accepts(value), value);
    }

    for (const value of refused) {
      assertFalse(dataType?.accepts(value), value);
    }
  });

  it("validates every item of a StringList", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();
    const list = { Type: "StringList", DataType: "ipv4-address" } as const;

    // When one list is all addresses, and another is not.
    const parameter = await simSsmParameterFactory.make(
      { ...list, Value: "10.0.0.1,10.0.0.2" },
      simAws,
    );
    const error = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make(
        { ...list, Name: "/myapp/other", Value: "10.0.0.1,here" },
        simAws,
      ),
    );

    // Then the second is refused.
    assertIdentical(parameter?.currentVersion.dataType, "ipv4-address");
    assertInstanceOf(error, SimSsmValidationException);
  });

  it("refuses a data type the parameter cannot have", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When writes name a data type of another parameter type, of the advanced
    // tier, of another service, and of none.
    const list = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make(
        { Type: "StringList", DataType: "integer", Value: "1" },
        simAws,
      ),
    );
    const standard = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ DataType: "json", Value: "{}" }, simAws),
    );
    const image = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ DataType: "aws:ec2:image" }, simAws),
    );
    const unknown = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ DataType: "colour" }, simAws),
    );

    // Then each says why.
    assertStringIncludes(list.message, "does not support a StringList");
    assertStringIncludes(standard.message, "needs the advanced");
    assertStringIncludes(image.message, "is not simulated");
    assertStringIncludes(unknown.message, "is not one Parameter Store has");
  });
});
