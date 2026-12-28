import {
  type CreateFunctionCommandInput,
  PublishVersionCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../src/service/lambda/function/code/lambda-zip-file-input.js";
import { publishChangedVersion } from "./changed-version.js";
import { createdFunctionFactory } from "./created-function.factory.js";

/**
 * A function with versions 1 and 2 published from it, whose handler answers
 * with the version it ran as.
 */
export const twoVersionFunctionFactory = new AsyncMappedFactory<
  CreateFunctionCommandInput,
  { readonly functionName: string },
  { simAws: SimAws }
>(
  () => ({
    FunctionName: `fn-${faker.string.alphanumeric(12)}`,
    Role: `arn:aws:iam::111111111111:role/${faker.string.alpha(12)}`,
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (_event, context) => context.functionVersion,
      ),
    },
  }),
  async (input, { simAws }) => {
    const { FunctionName: functionName } = await createdFunctionFactory.make(
      input,
      { simAws },
    );
    await simAws
      .lambda()
      .publishVersion(
        new PublishVersionCommand({ FunctionName: functionName }),
      );
    await publishChangedVersion(simAws, functionName);

    return { functionName };
  },
);
