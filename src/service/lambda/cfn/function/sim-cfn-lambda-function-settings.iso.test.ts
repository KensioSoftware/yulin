import {
  GetFunctionConfigurationCommand,
  GetFunctionRecursionConfigCommand,
  InvokeCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/** Deploy one function with the given properties on top of the usual ones. */
async function deployed(
  simAws: SimAws,
  properties: SimCfnTemplateValueRecord,
): Promise<SimCfnDeployedStack> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: `stack-${faker.string.alphanumeric(8)}`,
    template: {
      Resources: {
        Orders: {
          Type: "AWS::Lambda::Function",
          Properties: {
            Role: "arn:aws:iam::111111111111:role/OrdersRole",
            Handler: "index.handler",
            Runtime: "nodejs22.x",
            Code: { ZipFile: "exports.handler = async () => null;" },
            ...properties,
          },
        },
      },
    },
  });
  await stack.waitForDeployComplete();

  return stack;
}

describe("Lambda CloudFormation function settings", () => {
  it("creates the function with the settings a template states", async () => {
    // Given a template stating the settings beside the function's code.
    const simAws = new SimAws();
    const FunctionName = `fn-${faker.string.alphanumeric(12)}`;
    const logGroupName = `/app/${faker.string.alphanumeric(8)}`;

    // When it is deployed.
    const stack = await deployed(simAws, {
      FunctionName,
      Architectures: ["arm64"],
      EphemeralStorage: { Size: 2048 },
      TracingConfig: { Mode: "Active" },
      RecursiveLoop: "Allow",
      LoggingConfig: {
        LogFormat: "JSON",
        LogGroup: logGroupName,
        ApplicationLogLevel: "DEBUG",
        SystemLogLevel: "WARN",
      },
    });

    // Then the function has them, and nothing was left out.
    assertArrayEmpty(stack.ignoredProperties);
    const read = await simAws
      .lambda()
      .getFunctionConfiguration(
        new GetFunctionConfigurationCommand({ FunctionName }),
      );
    assertObjectMatches(read, {
      Architectures: ["arm64"],
      EphemeralStorage: { Size: 2048 },
      TracingConfig: { Mode: "Active" },
      LoggingConfig: {
        LogFormat: "JSON",
        LogGroup: logGroupName,
        ApplicationLogLevel: "DEBUG",
        SystemLogLevel: "WARN",
      },
    });
    const recursion = await simAws
      .lambda()
      .getFunctionRecursionConfig(
        new GetFunctionRecursionConfigCommand({ FunctionName }),
      );
    assertIdentical(recursion.RecursiveLoop, "Allow");
  });

  it("deploys without the properties it does not simulate, and says so", async () => {
    // Given a template with a layer, a network and a misspelling.
    const simAws = new SimAws();
    const FunctionName = `fn-${faker.string.alphanumeric(12)}`;

    // When it is deployed.
    const stack = await deployed(simAws, {
      FunctionName,
      Layers: ["arn:aws:lambda:eu-west-2:111111111111:layer:shared:1"],
      VpcConfig: { SubnetIds: ["subnet-1"], SecurityGroupIds: ["sg-1"] },
      TimeOut: 30,
    });

    // Then each one is recorded against the function.
    assertArrayEquals(
      stack.ignoredProperties.map((ignored) => ignored.path),
      ["Layers", "VpcConfig", "TimeOut"],
    );

    // And the function runs.
    const invoked = await simAws
      .lambda()
      .invoke(new InvokeCommand({ FunctionName }));
    assertUndefined(invoked.FunctionError);
  });

  it("reads a number a template takes from a parameter", async () => {
    // Given a template sizing its function from a Number parameter.
    const simAws = new SimAws();
    const functionName = `fn-${faker.string.alphanumeric(12)}`;
    const size = faker.number.int({ min: 512, max: 900 });
    const sized = { Ref: "Size" };

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: `stack-${faker.string.alphanumeric(8)}`,
      template: {
        Parameters: { Size: { Type: "Number", Default: String(size) } },
        Resources: {
          Orders: {
            Type: "AWS::Lambda::Function",
            Properties: {
              FunctionName: functionName,
              Role: "arn:aws:iam::111111111111:role/OrdersRole",
              Handler: "index.handler",
              Runtime: "nodejs22.x",
              Code: { ZipFile: "exports.handler = async () => null;" },
              MemorySize: sized,
              Timeout: sized,
              EphemeralStorage: { Size: sized },
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    // Then the function has the parameter's value as each number.
    const read = await simAws
      .lambda()
      .getFunctionConfiguration(
        new GetFunctionConfigurationCommand({ FunctionName: functionName }),
      );
    assertObjectMatches(read, {
      MemorySize: size,
      Timeout: size,
      EphemeralStorage: { Size: size },
    });
  });

  it("refuses a setting of the wrong shape", async () => {
    // Given a template whose logging is a string.
    const simAws = new SimAws();

    // When it is deployed.
    const error = await assertThrowsErrorAsync(
      async () => await deployed(simAws, { LoggingConfig: "JSON" }),
    );

    // Then the property is named.
    assertInstanceOf(error, Error);
    assertStringIncludes(error.message, "LoggingConfig must be an object");
  });

  it("carries the settings of a SAM function across", async () => {
    // Given a SAM function stating them, with tracing under SAM's own name.
    const simAws = new SimAws();
    const functionName = `fn-${faker.string.alphanumeric(12)}`;

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: `stack-${faker.string.alphanumeric(8)}`,
      template: {
        Transform: "AWS::Serverless-2016-10-31",
        Parameters: { TraceMode: { Type: "String", Default: "Disabled" } },
        Globals: {
          Function: { Tracing: "Active", LoggingConfig: { LogFormat: "JSON" } },
        },
        Resources: {
          Orders: {
            Type: "AWS::Serverless::Function",
            Properties: {
              FunctionName: functionName,
              Handler: "index.handler",
              Runtime: "nodejs22.x",
              InlineCode: "exports.handler = async () => null;",
              Architectures: ["arm64"],
              Layers: ["arn:aws:lambda:eu-west-2:111111111111:layer:a:1"],
              LoggingConfig: { ApplicationLogLevel: "ERROR" },
            },
          },
          Untraced: {
            Type: "AWS::Serverless::Function",
            Properties: {
              FunctionName: `${functionName}-untraced`,
              Handler: "index.handler",
              Runtime: "nodejs22.x",
              InlineCode: "exports.handler = async () => null;",
              Tracing: { Ref: "TraceMode" },
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    // Then the Lambda function has them, its own log level beside the format
    // every function shares, and what was left out is recorded.
    const read = await simAws
      .lambda()
      .getFunctionConfiguration(
        new GetFunctionConfigurationCommand({ FunctionName: functionName }),
      );
    assertArrayEquals(read.Architectures, ["arm64"]);
    assertIdentical(read.TracingConfig.Mode, "Active");
    assertIdentical(read.LoggingConfig.LogFormat, "JSON");
    assertIdentical(read.LoggingConfig.ApplicationLogLevel, "ERROR");
    assertArrayEquals(
      stack.ignoredProperties
        .map((ignored) => ignored.path)
        .toSorted((a, b) => a.localeCompare(b)),
      ["Layers", "TracingConfig.Mode"],
    );
  });
});
