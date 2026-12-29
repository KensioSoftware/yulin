/* oxlint-disable no-console -- printing is what these handlers are here to do. */
import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  InvokeCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertStringMatches,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../code/lambda-zip-file-input.js";
import { makeLambdaCodeZip } from "../code/make-lambda-code-zip.js";

describe("Lambda log group configuration", () => {
  it("shares one log group between functions", async () => {
    // Given two functions configured with the same log group.
    const simAws = new SimAws();
    const LogGroup = `/app/${faker.string.alphanumeric(10)}`;
    const functions = await Promise.all(
      ["first", "second"].map(
        async (line) =>
          await createdFunctionFactory.make(
            {
              LoggingConfig: { LogGroup },
              Code: {
                ZipFile: makeLambdaZipFileInput((_event, context) => {
                  console.log(line);

                  return [
                    context.logGroupName,
                    context.logStreamName,
                    process.env["AWS_LAMBDA_LOG_GROUP_NAME"],
                    process.env["AWS_LAMBDA_LOG_FORMAT"],
                  ];
                }),
              },
            },
            { simAws },
          ),
      ),
    );

    // When both are invoked.
    for (const { FunctionName } of functions) {
      // oxlint-disable-next-line no-await-in-loop -- in order, to read the lines back in order.
      const { Payload } = await simAws
        .lambda()
        .invoke(new InvokeCommand({ FunctionName }));
      assertNonNullable(Payload);
      const [group, stream, variable, format] = JSON.parse(
        Buffer.from(Payload).toString(),
      ) as (string | null)[];

      // Then the handler is told the group, and a stream naming the function.
      assertIdentical(group, LogGroup);
      assertIdentical(variable, LogGroup);
      assertIdentical(format, null);
      assertStringMatches(
        String(stream),
        /^\d{4}\/\d{2}\/\d{2}\/fn-\w+\[\$LATEST\]\[[\da-f]{32}\]$/v,
      );
      assertStringIncludes(String(stream), FunctionName);
    }

    // And both functions' lines are in it.
    const found = await simAws
      .logs()
      .filterLogEvents(new FilterLogEventsCommand({ logGroupName: LogGroup }));
    const messages = found.events?.map((event) => event.message) ?? [];
    assertArrayEquals(
      messages.filter((message) => /^(?:first|second)$/v.test(message)),
      ["first", "second"],
    );
  });

  it("moves a warm function onto a changed log configuration", async () => {
    // Given a warm zip function reading the level it logs at.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Code: {
          ZipFile: makeLambdaCodeZip(`exports.handler = async () => {
            console.log("level", process.env.AWS_LAMBDA_LOG_LEVEL);
          };`),
        },
      },
      { simAws },
    );
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // When it is moved to JSON in another log group.
    const LogGroup = `/app/${faker.string.alphanumeric(10)}`;
    await simAws.lambda().updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName,
        LoggingConfig: { LogFormat: "JSON", LogGroup },
      }),
    );
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // Then the next invocation logs there, in the new format.
    const found = await simAws
      .logs()
      .filterLogEvents(new FilterLogEventsCommand({ logGroupName: LogGroup }));
    const messages = found.events?.map((event) => event.message) ?? [];
    assertStringIncludes(messages.join("\n"), '"message":"level INFO"');
  });
});
