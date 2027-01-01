import {
  CreateFunctionCommand,
  InvokeCommand,
  type CreateFunctionCommandInput,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../src/service/iam/role/sim-iam-role-with-policy.factory.js";
import { makeLambdaCodeZip } from "../../src/service/lambda/function/code/make-lambda-code-zip.js";

/** The layer AWS publishes the extension under in the default Region. */
export const parametersSecretsLayerArn =
  "arn:aws:lambda:us-east-1:177933569100:layer:AWS-Parameters-and-Secrets-Lambda-Extension:171";

/** One request the function is asked to send to its extension. */
export interface ExtensionRequest {
  readonly path: string;
  readonly port?: number;
  readonly method?: string;
  /** The token header, where it is not the function's session token. */
  readonly token?: string;
}

export interface ExtensionAnswer {
  readonly statusCode: number;
  readonly body: Record<string, unknown>;
}

interface ParametersSecretsFunctionInput {
  readonly name: string;
  readonly actions: readonly string[];
  readonly variables: Readonly<Record<string, string>>;
  readonly settings: Partial<CreateFunctionCommandInput>;
}

/**
 * A function with the AWS Parameters and Secrets Lambda extension, whose
 * handler sends the request it is invoked with to the extension and returns
 * the answer. It makes the function's name.
 */
export const parametersSecretsFunctionFactory = new AsyncMappedFactory<
  ParametersSecretsFunctionInput,
  string,
  { simAws: SimAws }
>(
  () => ({
    name: `fn-${faker.string.alphanumeric(12)}`,
    actions: [
      "ssm:GetParameter",
      "secretsmanager:GetSecretValue",
      "kms:Decrypt",
    ],
    variables: {},
    settings: {},
  }),
  async ({ name, actions, variables, settings }, { simAws }) => {
    const role = await simIamRoleWithPolicyFactory.make(
      { roleName: `role-${faker.string.alphanumeric(12)}`, actions },
      simAws,
    );
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: name,
        Role: role.Arn,
        Handler: "index.handler",
        Runtime: "nodejs22.x",
        Layers: [parametersSecretsLayerArn],
        Environment: { Variables: variables },
        Code: {
          ZipFile: makeLambdaCodeZip(`
            exports.handler = async (request) => {
              const { path, port = 2773, method = "GET" } = request;
              const { token = process.env.AWS_SESSION_TOKEN } = request;
              const response = await fetch(\`http://localhost:\${port}\${path}\`, {
                method,
                headers: { "X-Aws-Parameters-Secrets-Token": token },
              });
              return {
                statusCode: response.status,
                body: JSON.parse(await response.text()),
              };
            };
          `),
        },
        ...settings,
      }),
    );
    await simAws.backgroundTasksComplete();

    return name;
  },
);

/** Invoke a function and give what it returned, or the error it failed with. */
export async function invokedPayload(
  simAws: SimAws,
  functionName: string,
  event: unknown = {},
): Promise<unknown> {
  const Payload = Buffer.from(JSON.stringify(event));
  const invoked = await simAws
    .lambda()
    .invoke(new InvokeCommand({ FunctionName: functionName, Payload }));

  return JSON.parse(Buffer.from(invoked.Payload ?? []).toString());
}

/** Have a function made above send one request to its extension. */
export async function extensionAnswer(
  simAws: SimAws,
  functionName: string,
  request: ExtensionRequest,
): Promise<ExtensionAnswer> {
  return (await invokedPayload(
    simAws,
    functionName,
    request,
  )) as ExtensionAnswer;
}
