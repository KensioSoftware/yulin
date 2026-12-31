import {
  DescribeParametersCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSsmInvalidAllowedPatternException } from "../../error/sim-ssm-policy.error.js";
import {
  SimSsmParameterPatternMismatchException,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";
import { simSsmParameterFactory } from "../sim-ssm-parameter.factory.js";

describe("SSM AllowedPattern", () => {
  it("holds later writes to the pattern the parameter has", async () => {
    // Given a parameter restricted to digits.
    const simAws = new SimAws();
    await simSsmParameterFactory.make(
      { Value: "5432", AllowedPattern: String.raw`\d+` },
      simAws,
    );

    // When an overwrite naming no pattern breaks it, matching only in part.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.ssm().putParameter(
        new PutParameterCommand({
          Name: "/myapp/db-host",
          Value: "port 5432",
          Overwrite: true,
        }),
      ),
    );

    // Then the value is refused, and the parameter still reports its pattern.
    assertInstanceOf(error, SimSsmParameterPatternMismatchException);
    const described = await simAws
      .ssm()
      .describeParameters(new DescribeParametersCommand({}));
    assertIdentical(described.Parameters?.[0]?.AllowedPattern, String.raw`\d+`);
    assertIdentical(described.Parameters[0].Version, 1);
  });

  it("refuses a pattern that is not a regular expression", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a pattern does not compile, and when one is too long.
    const broken = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ AllowedPattern: "[a-z" }, simAws),
    );
    const long = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ AllowedPattern: "a".repeat(1025) }, simAws),
    );

    // Then each is refused.
    assertInstanceOf(broken, SimSsmInvalidAllowedPatternException);
    assertInstanceOf(long, SimSsmValidationException);
  });

  it("refuses values and descriptions Parameter Store never stores", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a value nests a parameter, and a description is too long.
    const nested = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ Value: "{{ssm:other}}" }, simAws),
    );
    const description = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make({ Description: "x".repeat(1025) }, simAws),
    );

    // Then each is refused.
    assertStringIncludes(nested.message, "can't nest another parameter");
    assertStringIncludes(description.message, "1024 characters");
  });

  it.for([
    String.raw`\A\d+\z`,
    String.raw`\p{Digit}+`,
    "[a-z&&[^b]]+",
    "(?i)abc",
    "(?>a+)b",
    String.raw`\d++`,
  ])("refuses the Java syntax in %s", async (pattern) => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a pattern uses syntax JavaScript lacks or reads another way.
    const error = await assertThrowsErrorAsync(async () =>
      simSsmParameterFactory.make(
        { Value: "123", AllowedPattern: pattern },
        simAws,
      ),
    );

    // Then it is refused by name, whatever the value.
    assertInstanceOf(error, SimSsmInvalidAllowedPatternException);
    assertStringIncludes(error.message, "Java regular expression syntax");
  });

  it("takes escaped backslashes and punctuation", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a pattern matches a backslash followed by a letter.
    const parameter = await simSsmParameterFactory.make(
      {
        Value: String.raw`C:\App-1`,
        AllowedPattern: String.raw`[A-Z]:\\App\-[\d*+]`,
      },
      simAws,
    );

    // Then the value is accepted.
    assertIdentical(parameter?.currentVersion.version, 1);
  });
});
