import { setImmediate } from "node:timers/promises";

import { InvokeCommand } from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import { assertArrayLength, assertObjectMatches } from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../code/lambda-zip-file-input.js";

describe("lines a handler writes in parts", () => {
  it("keeps the unfinished lines of overlapping invocations apart", async () => {
    // Given a function that writes half a line, waits, and finishes it, with a
    // level no filter can read.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON" },
        Code: {
          ZipFile: makeLambdaZipFileInput(async (event: { id: string }) => {
            process.stdout.write('{"timestamp":"2026-01-01T00:00:00Z",');
            await setImmediate();
            process.stdout.write(
              `"level":{"toString":null},"id":"${event.id}"}\n`,
            );
          }),
        },
      },
      { simAws },
    );
    const ids = [faker.string.uuid(), faker.string.uuid()];

    // When it runs twice at once.
    const tails = await Promise.all(
      ids.map(async (id) => {
        const { LogResult = "" } = await simAws.lambda().invoke(
          new InvokeCommand({
            FunctionName,
            LogType: "Tail",
            Payload: JSON.stringify({ id }),
          }),
        );

        return Buffer.from(LogResult, "base64").toString();
      }),
    );

    // Then each tail holds its own whole line, and not the other's.
    for (const id of ids) {
      const holding = tails.filter((tail) => tail.includes(id));
      assertArrayLength(holding, 1);
      const line = holding[0]
        .split("\n")
        .find((candidate) => candidate.includes(id));
      assertObjectMatches(JSON.parse(line ?? "null"), { id });
    }
  });
});
