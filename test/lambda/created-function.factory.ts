import {
  CreateFunctionCommand,
  type CreateFunctionCommandInput,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimCreateFunctionCommandOutput } from "../../src/service/lambda/command/create-function/create-function.command.js";
import { makeLambdaCodeZip } from "../../src/service/lambda/function/code/make-lambda-code-zip.js";

/**
 * A function made by CreateFunction in a test's own simulated AWS, settled
 * into its `Active` state. A test states the inputs it is about.
 */
export const createdFunctionFactory = new AsyncMappedFactory<
  CreateFunctionCommandInput,
  SimCreateFunctionCommandOutput,
  { simAws: SimAws }
>(
  () => ({
    FunctionName: `fn-${faker.string.alphanumeric(12)}`,
    Role: `arn:aws:iam::111111111111:role/${faker.string.alpha(12)}`,
    Handler: "index.handler",
    Runtime: "nodejs22.x",
    Code: {
      ZipFile: makeLambdaCodeZip("exports.handler = async () => null;"),
    },
  }),
  async (input, { simAws }) => {
    const created = await simAws
      .lambda()
      .createFunction(new CreateFunctionCommand(input));
    await simAws.backgroundTasksComplete();

    return created;
  },
);
