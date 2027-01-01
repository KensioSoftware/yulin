import { AsyncMappedFactory } from "@kensio/part-factory";

import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import type { SimLambda } from "../../lambda/sim-lambda.js";
import { assertDefined } from "../../../util/type-guard/defined.js";
import { simElbV2ServicePrincipal } from "./sim-elbv2-target-functions.js";

/**
 * What a test asks for when it wants a function a target group will take.
 */
export interface SimElbV2TargetFunctionInput {
  readonly name: string;
  readonly handler: (event: never) => unknown;
}

/**
 * Creates a Lambda function that grants every load balancer the invoke action,
 * and answers with its ARN.
 *
 * The permission names no target group, because a function has to grant it
 * before it can be registered in one.
 */
export const simElbV2TargetFunctionFactory = new AsyncMappedFactory<
  SimElbV2TargetFunctionInput,
  string,
  SimLambda
>(
  () => ({
    name: "checkout",
    handler: (): unknown => ({ statusCode: 200, body: "checkout" }),
  }),
  async (input, simLambda) => {
    const { FunctionArn: functionArn } = await simLambda.createFunction({
      input: {
        FunctionName: input.name,
        Role: `arn:aws:iam::888888888888:role/${input.name}-role`,
        Code: { ZipFile: makeLambdaZipFileInput(input.handler) },
      },
    });

    assertDefined(functionArn, `Sim Lambda gave ${input.name} no ARN`);

    await simLambda.addPermission({
      input: {
        FunctionName: input.name,
        StatementId: "elb-invoke",
        Action: "lambda:InvokeFunction",
        Principal: simElbV2ServicePrincipal,
      },
    });

    return functionArn;
  },
);
