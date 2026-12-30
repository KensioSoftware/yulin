import {
  type CreateFunctionCommandInput,
  GetFunctionConfigurationCommand,
  PublishVersionCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  type UpdateFunctionConfigurationCommandInput,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimLambdaInvalidParameterValueException,
  SimLambdaValidationException,
} from "../../error/sim-lambda.error.js";
import { makeLambdaCodeZip } from "../code/make-lambda-code-zip.js";

describe("Lambda function settings", () => {
  it("reports what real Lambda defaults a setting to", async () => {
    // Given a function created with none of them, at a known time.
    const simAws = new SimAws({
      clock: new SimFixedClock(new Date("2026-04-05T06:07:08.009Z")),
    });

    // When it is created.
    const created = await createdFunctionFactory.make({}, { simAws });

    // Then its configuration states the defaults.
    assertObjectMatches(created, {
      LastModified: "2026-04-05T06:07:08.009+0000",
      PackageType: "Zip",
      Architectures: ["x86_64"],
      EphemeralStorage: { Size: 512 },
      TracingConfig: { Mode: "PassThrough" },
      LoggingConfig: {
        LogFormat: "Text",
        LogGroup: `/aws/lambda/${created.FunctionName}`,
      },
    });
  });

  it("changes the settings a request states and keeps the rest", async () => {
    // Given a function created with settings of its own.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Architectures: ["arm64"],
        EphemeralStorage: { Size: 1024 },
        TracingConfig: { Mode: "Active" },
        LoggingConfig: { LogFormat: "JSON", SystemLogLevel: "WARN" },
      },
      { simAws },
    );

    // When an update states some of them.
    const updated = await simAws.lambda().updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName,
        EphemeralStorage: { Size: 2048 },
        LoggingConfig: { ApplicationLogLevel: "ERROR" },
      }),
    );

    // Then the others are as they were.
    assertObjectMatches(updated, {
      Architectures: ["arm64"],
      EphemeralStorage: { Size: 2048 },
      TracingConfig: { Mode: "Active" },
      LoggingConfig: {
        LogFormat: "JSON",
        ApplicationLogLevel: "ERROR",
        SystemLogLevel: "WARN",
      },
    });
  });

  it("publishes a version with the settings it had", async () => {
    // Given a version published from a function, and a setting changed since.
    const simAws = new SimAws();
    const lambda = simAws.lambda();
    const { FunctionName } = await createdFunctionFactory.make(
      { EphemeralStorage: { Size: 600 } },
      { simAws },
    );
    await lambda.publishVersion(new PublishVersionCommand({ FunctionName }));
    await lambda.updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName,
        EphemeralStorage: { Size: 700 },
      }),
    );
    await simAws.backgroundTasksComplete();

    // When the function is published again.
    const second = await lambda.publishVersion(
      new PublishVersionCommand({ FunctionName }),
    );

    // Then the changed setting makes a new version, and the first keeps its
    // own.
    assertIdentical(second.Version, "2");
    assertIdentical(second.EphemeralStorage.Size, 700);
    const first = await lambda.getFunctionConfiguration(
      new GetFunctionConfigurationCommand({ FunctionName, Qualifier: "1" }),
    );
    assertIdentical(first.EphemeralStorage.Size, 600);
  });

  it("publishes a first version from CreateFunction", async () => {
    // Given a request asking for a version of the new function.
    const simAws = new SimAws();

    // When it is created.
    const created = await createdFunctionFactory.make(
      { Publish: true },
      { simAws },
    );

    // Then the answer is version 1.
    assertIdentical(created.Version, "1");
  });

  it("moves LastModified and the architecture on with the code", async () => {
    // Given a function made a minute ago.
    const simAws = new SimAws({ clock: new SimFixedClock(new Date()) });
    const created = await createdFunctionFactory.make({}, { simAws });
    await simAws.clock().advanceBy(60_000);

    // When its code is replaced with a build for another architecture.
    const updated = await simAws.lambda().updateFunctionCode(
      new UpdateFunctionCodeCommand({
        FunctionName: created.FunctionName,
        Architectures: ["arm64"],
        ZipFile: makeLambdaCodeZip("exports.handler = async () => 2;"),
      }),
    );

    // Then the configuration says so.
    assertArrayEquals(updated.Architectures, ["arm64"]);
    assertIdentical(
      Date.parse(updated.LastModified) - Date.parse(created.LastModified),
      60_000,
    );
  });

  it.each<[string, Partial<CreateFunctionCommandInput>, string]>([
    ["a timeout of nothing", { Timeout: 0 }, "'timeout'"],
    ["a fractional timeout", { Timeout: 1.5 }, "must be an integer"],
    ["too much memory", { MemorySize: 40_000 }, "'memorySize'"],
    ["too little memory", { MemorySize: 64 }, "'memorySize'"],
    [
      "too little storage",
      { EphemeralStorage: { Size: 256 } },
      "'ephemeralStorage.size'",
    ],
    [
      "a long description",
      { Description: faker.string.alpha(257) },
      "'description'",
    ],
    ["a handler with a space", { Handler: "index handler" }, "'handler'"],
    [
      "a malformed log group",
      { LoggingConfig: { LogGroup: "my group" } },
      "'loggingConfig.logGroup'",
    ],
    [
      "a mode tracing does not have",
      { TracingConfig: { Mode: "Sometimes" as "Active" } },
      "'tracingConfig.mode'",
    ],
    [
      "two architectures",
      { Architectures: ["arm64", "x86_64"] },
      "'architectures'",
    ],
  ])("refuses %s", async (_case, input, message) => {
    // Given a request with a value outside what the Lambda API allows.
    const simAws = new SimAws();

    // When the function is created.
    const error = await assertThrowsErrorAsync(
      async () => await createdFunctionFactory.make(input, { simAws }),
    );

    // Then the member is named, as real Lambda names it.
    assertInstanceOf(error, SimLambdaValidationException);
    assertStringIncludes(error.message, message);
  });

  it("refuses a log level for text logs, and changes nothing", async () => {
    // Given a function logging plain text.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make({}, { simAws });

    // When an update gives it a level.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.lambda().updateFunctionConfiguration(
          new UpdateFunctionConfigurationCommand({
            FunctionName,
            Timeout: 30,
            LoggingConfig: { ApplicationLogLevel: "DEBUG" },
          }),
        ),
    );

    // Then it is refused, along with the setting beside it.
    assertInstanceOf(error, SimLambdaInvalidParameterValueException);
    const read = await simAws
      .lambda()
      .getFunctionConfiguration(
        new GetFunctionConfigurationCommand({ FunctionName }),
      );
    assertIdentical(read.Timeout, 3);
    assertIdentical(read.LastUpdateStatus, "Successful");
  });

  it.each<[string, Partial<UpdateFunctionConfigurationCommandInput>]>([
    ["Layers", { Layers: ["arn:aws:lambda:eu-west-2:111111111111:layer:a:1"] }],
    ["VpcConfig", { VpcConfig: { SubnetIds: ["subnet-1"] } }],
    ["SnapStart", { SnapStart: { ApplyOn: "PublishedVersions" } }],
  ])("refuses %s by name on create and on update", async (name, input) => {
    // Given a function, and a setting simulated Lambda has no behaviour for.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make({}, { simAws });

    // When either command states it.
    const errors = [
      await assertThrowsErrorAsync(
        async () => await createdFunctionFactory.make(input, { simAws }),
      ),
      await assertThrowsErrorAsync(
        async () =>
          await simAws.lambda().updateFunctionConfiguration(
            new UpdateFunctionConfigurationCommand({
              ...input,
              FunctionName,
            }),
          ),
      ),
    ];

    // Then both refusals name it.
    for (const error of errors) {
      assertInstanceOf(error, SimLambdaInvalidParameterValueException);
      assertStringIncludes(error.message, name);
    }
  });

  it("accepts an unsimulated setting stated as its default", async () => {
    // Given a request turning settings off, as infrastructure tools send.
    const simAws = new SimAws();

    // When the function is created.
    const created = await createdFunctionFactory.make(
      {
        Layers: [],
        KMSKeyArn: "",
        SnapStart: { ApplyOn: "None" },
        VpcConfig: { SubnetIds: [], SecurityGroupIds: [] },
      },
      { simAws },
    );

    // Then there is nothing to refuse.
    assertIdentical(created.PackageType, "Zip");
  });
});
