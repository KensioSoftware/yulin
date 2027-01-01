import {
  CreateFunctionCommand,
  GetFunctionConfigurationCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertInstanceOf,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { parametersSecretsLayerArn } from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import { makeLambdaCodeZip } from "../code/make-lambda-code-zip.js";

describe("Lambda function layers", () => {
  const otherLayerArn = "arn:aws:lambda:us-east-1:111111111111:layer:shared:1";

  async function reportedLayers(
    simAws: SimAws,
    FunctionName: string | undefined,
  ): Promise<readonly unknown[] | undefined> {
    const read = await simAws
      .lambda()
      .getFunctionConfiguration(
        new GetFunctionConfigurationCommand({ FunctionName }),
      );

    return read.Layers?.map((layer) => layer.Arn);
  }

  async function deployedWithLayers(
    simAws: SimAws,
    FunctionName: string,
    Layers: SimCfnTemplateValue,
  ): Promise<SimCfnDeployedStack> {
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: `stack-${faker.string.alphanumeric(8)}`,
      template: {
        Resources: {
          Orders: {
            Type: "AWS::Lambda::Function",
            Properties: {
              FunctionName,
              Role: "arn:aws:iam::111111111111:role/OrdersRole",
              Handler: "index.handler",
              Runtime: "nodejs22.x",
              Code: { ZipFile: "exports.handler = async () => null;" },
              Layers,
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    return stack;
  }

  it("reports the extension's layer, and takes it off again", async () => {
    // Given a function created with the extension.
    const simAws = new SimAws();
    const { FunctionName, Layers } = await createdFunctionFactory.make(
      { Layers: [parametersSecretsLayerArn] },
      { simAws },
    );
    assertObjectMatches(Layers?.[0], { Arn: parametersSecretsLayerArn });

    // When another setting changes, and then the layers do.
    await simAws
      .lambda()
      .updateFunctionConfiguration(
        new UpdateFunctionConfigurationCommand({ FunctionName, Timeout: 9 }),
      );
    const kept = await reportedLayers(simAws, FunctionName);
    await simAws.backgroundTasksComplete();
    await simAws
      .lambda()
      .updateFunctionConfiguration(
        new UpdateFunctionConfigurationCommand({ FunctionName, Layers: [] }),
      );

    // Then the first change kept the layer and the second removed it.
    assertArrayEquals(kept ?? [], [parametersSecretsLayerArn]);
    assertUndefined(await reportedLayers(simAws, FunctionName));
  });

  it("keeps its layers where the request's own list changes later", async () => {
    // Given a function created from a list the caller holds on to.
    const simAws = new SimAws();
    const layerArns = [parametersSecretsLayerArn];
    const FunctionName = `fn-${faker.string.alphanumeric(12)}`;
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName,
        Role: "arn:aws:iam::111111111111:role/OrdersRole",
        Handler: "index.handler",
        Runtime: "nodejs22.x",
        Code: { ZipFile: makeLambdaCodeZip("exports.handler = () => null;") },
        Layers: layerArns,
      }),
    );

    // When the caller empties the list.
    layerArns.length = 0;

    // Then the function still has the layer.
    assertArrayEquals((await reportedLayers(simAws, FunctionName)) ?? [], [
      parametersSecretsLayerArn,
    ]);
  });

  it.each([
    ["another layer", otherLayerArn],
    [
      "the extension in another Region",
      parametersSecretsLayerArn.replace("us-east-1", "eu-west-2"),
    ],
    [
      "the extension under an Account that does not publish it there",
      parametersSecretsLayerArn.replace("177933569100", "133256977650"),
    ],
  ])("refuses %s", async (_case, layerArn) => {
    // Given a request stating it.
    const simAws = new SimAws();

    // When the function is created.
    const error = await assertThrowsErrorAsync(
      async () =>
        await createdFunctionFactory.make({ Layers: [layerArn] }, { simAws }),
    );

    // Then the ARN is named.
    assertInstanceOf(error, SimLambdaInvalidParameterValueException);
    assertStringIncludes(error.message, layerArn);
  });

  it("deploys the extension from a template with nothing to report", async () => {
    // Given a template stating the extension alone.
    const simAws = new SimAws();
    const functionName = `fn-${faker.string.alphanumeric(12)}`;

    // When it is deployed.
    const stack = await deployedWithLayers(simAws, functionName, [
      parametersSecretsLayerArn,
    ]);

    // Then the function has it.
    assertArrayEmpty(stack.ignoredProperties);
    assertArrayEquals((await reportedLayers(simAws, functionName)) ?? [], [
      parametersSecretsLayerArn,
    ]);
  });

  it("keeps the extension beside a layer it leaves out of a template", async () => {
    // Given a template stating the extension and a layer of the team's own.
    const simAws = new SimAws();
    const functionName = `fn-${faker.string.alphanumeric(12)}`;

    // When it is deployed.
    const stack = await deployedWithLayers(simAws, functionName, [
      otherLayerArn,
      parametersSecretsLayerArn,
    ]);

    // Then the function has the extension, and the property is recorded.
    assertArrayEquals((await reportedLayers(simAws, functionName)) ?? [], [
      parametersSecretsLayerArn,
    ]);
    assertArrayEquals(
      stack.ignoredProperties.map((ignored) => ignored.path),
      ["Layers"],
    );
  });
});
