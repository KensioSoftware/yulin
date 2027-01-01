import { get } from "node:http";
import { text } from "node:stream/consumers";
import { PutParameterCommand } from "@aws-sdk/client-ssm";
import { faker } from "@faker-js/faker";
import {
  assertIdentical,
  assertObjectMatches,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  extensionAnswer,
  invokedPayload,
  parametersSecretsFunctionFactory,
  parametersSecretsLayerArn,
} from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../code/lambda-zip-file-input.js";
import { makeLambdaCodeZip } from "../code/make-lambda-code-zip.js";

describe("AWS Parameters and Secrets Lambda extension on a function", () => {
  /** A simulation whose parameter `host` has a value of its own. */
  async function simAwsWithHost(
    Value: string = faker.internet.domainName(),
  ): Promise<SimAws> {
    const simAws = new SimAws();
    await simAws
      .ssm()
      .putParameter(
        new PutParameterCommand({ Name: "host", Value, Type: "String" }),
      );

    return simAws;
  }

  const url = "http://localhost:2773/systemsmanager/parameters/get?name=host";

  function tokenHeader(): Record<string, string> {
    return {
      "X-Aws-Parameters-Secrets-Token": process.env["AWS_SESSION_TOKEN"] ?? "",
    };
  }

  it("answers an in-process handler through fetch and node:http", async () => {
    // Given a handler of the test's own, asking by both clients.
    const Value = faker.internet.domainName();
    const simAws = await simAwsWithHost(Value);
    const name = await parametersSecretsFunctionFactory.make(
      {
        settings: {
          Code: {
            ZipFile: makeLambdaZipFileInput(async () => {
              const headers = tokenHeader();
              const fetched = await fetch(url, { headers });
              const got = await new Promise<string>((resolve, reject) => {
                get(url, { headers }, (message) => {
                  resolve(text(message));
                }).on("error", reject);
              });

              return [await fetched.json(), JSON.parse(got)] as unknown[];
            }),
          },
        },
      },
      { simAws },
    );

    // When it is invoked.
    const read = await invokedPayload(simAws, name);

    // Then both had the parameter.
    assertObjectMatches(read as object, [
      { Parameter: { Value } },
      { Parameter: { Value } },
    ]);
  });

  it("answers on the port the function declares, and by loopback address", async () => {
    // Given a function moving the extension to another port.
    const Value = faker.internet.domainName();
    const simAws = await simAwsWithHost(Value);
    const name = await parametersSecretsFunctionFactory.make(
      {
        variables: { PARAMETERS_SECRETS_EXTENSION_HTTP_PORT: "80" },
        settings: {
          Code: {
            ZipFile: makeLambdaZipFileInput(async () => {
              // Port 80 is left out of a URL, being the scheme's default.
              const response = await fetch(
                "http://127.0.0.1/systemsmanager/parameters/get?name=host",
                { headers: tokenHeader() },
              );

              return await response.json();
            }),
          },
        },
      },
      { simAws },
    );

    // When it is invoked.
    const read = await invokedPayload(simAws, name);

    // Then that port answered.
    assertObjectMatches(read as object, { Parameter: { Value } });
  });

  it("runs the extension built for the function's architecture", async () => {
    // Given an arm64 function with the arm64 layer.
    const Value = faker.internet.domainName();
    const simAws = await simAwsWithHost(Value);
    const name = await parametersSecretsFunctionFactory.make(
      {
        settings: {
          Architectures: ["arm64"],
          Layers: [
            parametersSecretsLayerArn.replace("Extension:", "Extension-Arm64:"),
          ],
        },
      },
      { simAws },
    );

    // When its handler asks for the parameter.
    const answer = await extensionAnswer(simAws, name, {
      path: "/systemsmanager/parameters/get?name=host",
    });

    // Then the extension answered.
    assertObjectMatches(answer.body, { Parameter: { Value } });
  });

  it("is absent from a function its handler invokes that has no layer", async () => {
    // Given a function without the layer, saying whether anything answers it
    // as its module is loaded and as its handler runs.
    const simAws = await simAwsWithHost();
    const inner = await parametersSecretsFunctionFactory.make(
      {
        // A port nothing on the host can be listening on.
        settings: {
          Layers: [],
          Code: {
            ZipFile: makeLambdaCodeZip(`
              const ask = async () =>
                await fetch("http://localhost:1/").then(
                  () => "answered",
                  () => "refused",
                );
              const atColdStart = ask();
              exports.handler = async () => [await atColdStart, await ask()];
            `),
          },
        },
      },
      { simAws },
    );

    // And one with it on the same port, whose handler invokes the first.
    const outer = await parametersSecretsFunctionFactory.make(
      {
        variables: { PARAMETERS_SECRETS_EXTENSION_HTTP_PORT: "1" },
        settings: {
          Code: {
            ZipFile: makeLambdaZipFileInput(async () => {
              const response = await fetch("http://localhost:1/");
              const nested = await simAws.runAs(
                simAws.account().rootPrincipal,
                async () => await invokedPayload(simAws, inner),
              );

              return [response.status, nested];
            }),
          },
        },
      },
      { simAws },
    );

    // When the outer one is invoked.
    const reached = await invokedPayload(simAws, outer);

    // Then only its own localhost has the extension.
    assertIdentical(JSON.stringify(reached), '[401,["refused","refused"]]');
  });

  it("keeps what it has cached from the cold start of another function", async () => {
    // Given a function without the layer, whose role may read nothing, asking
    // for a parameter as its module is loaded.
    const simAws = await simAwsWithHost();
    const ask = `
      const ask = async () =>
        await fetch("http://localhost:1/systemsmanager/parameters/get?name=host", {
          headers: {
            "X-Aws-Parameters-Secrets-Token": process.env.AWS_SESSION_TOKEN,
          },
        }).then((response) => response.status, () => "refused");
    `;
    const inner = await parametersSecretsFunctionFactory.make(
      {
        actions: ["sqs:SendMessage"],
        settings: {
          Layers: [],
          Code: {
            ZipFile: makeLambdaCodeZip(`
              ${ask}
              const atColdStart = ask();
              exports.handler = async () => await atColdStart;
            `),
          },
        },
      },
      { simAws },
    );

    // And one with it on the same port, which caches that parameter and then
    // invokes the first.
    const outer = await parametersSecretsFunctionFactory.make(
      {
        actions: ["ssm:GetParameter", "lambda:InvokeFunction"],
        variables: {
          PARAMETERS_SECRETS_EXTENSION_HTTP_PORT: "1",
          INNER: inner,
        },
        settings: {
          Code: {
            ZipFile: makeLambdaCodeZip(`
              const { InvokeCommand, LambdaClient } = require("@aws-sdk/client-lambda");
              ${ask}
              exports.handler = async () => {
                const cached = await ask();
                const { Payload } = await new LambdaClient({}).send(
                  new InvokeCommand({ FunctionName: process.env.INNER }),
                );
                return [cached, JSON.parse(Buffer.from(Payload).toString())];
              };
            `),
          },
        },
      },
      { simAws },
    );

    // When the outer one is invoked.
    const reached = await invokedPayload(simAws, outer);

    // Then the first function's request found no extension to answer it.
    assertIdentical(JSON.stringify(reached), '[200,"refused"]');
  });

  it("answers handler code and not the function's cold start", async () => {
    // Given a function that asks as its module is loaded, on a port nothing on
    // the host can be listening on.
    const simAws = await simAwsWithHost();
    const name = await parametersSecretsFunctionFactory.make(
      {
        variables: { PARAMETERS_SECRETS_EXTENSION_HTTP_PORT: "1" },
        settings: {
          Code: {
            ZipFile: makeLambdaCodeZip(`
              const ask = async () =>
                await fetch("http://localhost:1/").then(
                  () => "answered",
                  () => "refused",
                );
              const atColdStart = ask();
              exports.handler = async () => [await atColdStart, await ask()];
            `),
          },
        },
      },
      { simAws },
    );

    // When it is invoked.
    const reached = await invokedPayload(simAws, name);

    // Then only the handler's own request was answered.
    assertIdentical(JSON.stringify(reached), '["refused","answered"]');
  });

  it.each([
    ["SSM_PARAMETER_STORE_TTL", "301"],
    ["SECRETS_MANAGER_TTL", "5m"],
    ["PARAMETERS_SECRETS_EXTENSION_CACHE_SIZE", "1001"],
    ["PARAMETERS_SECRETS_EXTENSION_HTTP_PORT", "0"],
    ["PARAMETERS_SECRETS_EXTENSION_CACHE_ENABLED", "yes"],
  ])("fails the invocation where %s is %s", async (variable, value) => {
    // Given a function declaring a value outside the documented range.
    const simAws = await simAwsWithHost();
    const name = await parametersSecretsFunctionFactory.make(
      { variables: { [variable]: value } },
      { simAws },
    );

    // When it is invoked.
    const failure = (await invokedPayload(simAws, name)) as Record<
      string,
      string
    >;

    // Then the variable is what the error names.
    assertIdentical(failure["errorType"], "Extension.ConfigInvalid");
    assertStringIncludes(failure["errorMessage"] ?? "", variable);
  });
});
