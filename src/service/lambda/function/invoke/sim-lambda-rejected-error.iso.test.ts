import { InvokeCommand } from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimLambdaErrorDocument } from "../../command/invoke/invoke-payload.js";
import { makeLambdaCodeZip } from "../code/make-lambda-code-zip.js";

/** What Invoke answers for zip code that fails. */
async function failureOf(source: string): Promise<SimLambdaErrorDocument> {
  const simAws = new SimAws();
  const { FunctionName } = await createdFunctionFactory.make(
    { Code: { ZipFile: makeLambdaCodeZip(source) } },
    { simAws },
  );
  const { Payload } = await simAws
    .lambda()
    .invoke(new InvokeCommand({ FunctionName }));
  assertNonNullable(Payload);

  return JSON.parse(Buffer.from(Payload).toString()) as SimLambdaErrorDocument;
}

describe("Lambda errors from zip code", () => {
  it.each([
    ["throws", "async () => { throw new TypeError(message); }"],
    [
      "passes to its callback",
      "(event, context, done) => { done(new TypeError(message)); }",
    ],
    [
      "throws before returning a promise",
      "() => { throw new TypeError(message); }",
    ],
  ])("reports the type and stack of an error it %s", async (_how, handler) => {
    // Given zip code failing with a typed error, in a sandbox whose error
    // constructors are its own.
    const message = faker.lorem.sentence();

    // When it is invoked.
    const failure = await failureOf(
      `const message = ${JSON.stringify(message)};\n` +
        `exports.handler = ${handler};`,
    );

    // Then the caller is told the type, and which line of the code threw it.
    assertIdentical(failure.errorType, "TypeError");
    assertIdentical(failure.errorMessage, message);
    assertStringIncludes(failure.trace.join("\n"), "index.js:2:");
  });

  it("reports a thrown object by its message", async () => {
    // Given zip code throwing an object that is no error.
    const message = faker.lorem.sentence();

    // When it is invoked.
    const failure = await failureOf(
      `exports.handler = async () => { throw { message: ${JSON.stringify(message)} }; };`,
    );

    // Then the message is what the caller reads.
    assertIdentical(failure.errorType, "Error");
    assertIdentical(failure.errorMessage, message);
  });
});
