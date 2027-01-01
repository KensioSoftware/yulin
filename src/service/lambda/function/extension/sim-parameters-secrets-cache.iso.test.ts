import {
  PublishVersionCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateSecretCommand,
  PutSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import { PutParameterCommand } from "@aws-sdk/client-ssm";
import { faker } from "@faker-js/faker";
import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  extensionAnswer,
  parametersSecretsFunctionFactory,
} from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("AWS Parameters and Secrets Lambda extension cache", () => {
  async function putParameter(
    simAws: SimAws,
    Name: string,
    Value: string,
  ): Promise<void> {
    await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name,
        Value,
        Type: "String",
        Overwrite: true,
      }),
    );
  }

  async function readParameter(
    simAws: SimAws,
    functionName: string,
    name: string,
  ): Promise<unknown> {
    const { body } = await extensionAnswer(simAws, functionName, {
      path: `/systemsmanager/parameters/get?name=${name}`,
    });

    return (body["Parameter"] as Record<string, unknown>)["Value"];
  }

  async function readSecret(
    simAws: SimAws,
    functionName: string,
    name: string,
  ): Promise<unknown> {
    const { body } = await extensionAnswer(simAws, functionName, {
      path: `/secretsmanager/get?secretId=${name}`,
    });

    return body["SecretString"];
  }

  it("serves a parameter for 300 seconds of simulated time by default", async () => {
    // Given a parameter the extension has read, and that has since changed.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });
    await putParameter(simAws, "host", "old");
    await readParameter(simAws, name, "host");
    await putParameter(simAws, "host", "new");

    // When it is read just inside the time to live, and again at its end.
    await simAws.clock().advanceBy({ seconds: 290 });
    const cached = await readParameter(simAws, name, "host");
    await simAws.clock().advanceBy({ seconds: 10 });
    const expired = await readParameter(simAws, name, "host");

    // Then the old value lasted until then.
    assertIdentical(cached, "old");
    assertIdentical(expired, "new");
  });

  it("takes a time to live for each service from its own variable", async () => {
    // Given parameters cached for a minute and secrets not at all.
    const simAws = new SimAws();
    const secretName = `app-${faker.string.alphanumeric(8)}`;
    const name = await parametersSecretsFunctionFactory.make(
      {
        variables: { SSM_PARAMETER_STORE_TTL: "60", SECRETS_MANAGER_TTL: "0" },
      },
      { simAws },
    );
    await putParameter(simAws, "host", "old");
    await simAws
      .secretsManager()
      .createSecret(
        new CreateSecretCommand({ Name: secretName, SecretString: "old" }),
      );
    await readParameter(simAws, name, "host");
    await readSecret(simAws, name, secretName);

    // When both change.
    await putParameter(simAws, "host", "new");
    await simAws.secretsManager().putSecretValue(
      new PutSecretValueCommand({
        SecretId: secretName,
        SecretString: "new",
      }),
    );

    // Then the secret is read again at once.
    assertIdentical(await readSecret(simAws, name, secretName), "new");

    // And the parameter once its minute is over.
    assertIdentical(await readParameter(simAws, name, "host"), "old");
    await simAws.clock().advanceBy({ seconds: 60 });
    assertIdentical(await readParameter(simAws, name, "host"), "new");
  });

  it.each([
    { PARAMETERS_SECRETS_EXTENSION_CACHE_ENABLED: "false" },
    { PARAMETERS_SECRETS_EXTENSION_CACHE_SIZE: "0" },
  ])("holds nothing with %j", async (variables) => {
    // Given a parameter read with the cache off.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make(
      { variables },
      { simAws },
    );
    await putParameter(simAws, "host", "old");
    await readParameter(simAws, name, "host");

    // When it changes.
    await putParameter(simAws, "host", "new");

    // Then the next read sees it.
    assertIdentical(await readParameter(simAws, name, "host"), "new");
  });

  it("makes room by dropping the answer read longest ago", async () => {
    // Given a cache of two, holding two parameters, the first read again since.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make(
      { variables: { PARAMETERS_SECRETS_EXTENSION_CACHE_SIZE: "2" } },
      { simAws },
    );
    await putParameter(simAws, "one", "old");
    await putParameter(simAws, "two", "old");
    await putParameter(simAws, "three", "old");
    await readParameter(simAws, name, "one");
    await readParameter(simAws, name, "two");
    await readParameter(simAws, name, "one");
    await readParameter(simAws, name, "three");

    // When both change, after a third was read.
    await putParameter(simAws, "one", "new");
    await putParameter(simAws, "two", "new");

    // Then the first is still held and the second is not.
    assertIdentical(await readParameter(simAws, name, "one"), "old");
    assertIdentical(await readParameter(simAws, name, "two"), "new");
  });

  it("starts empty after the function's configuration changes", async () => {
    // Given a cached parameter that has since changed.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });
    await putParameter(simAws, "host", "old");
    await readParameter(simAws, name, "host");
    await putParameter(simAws, "host", "new");

    // When the function is reconfigured, replacing its environment.
    await simAws.lambda().updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName: name,
        Timeout: 10,
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the new value is read.
    assertIdentical(await readParameter(simAws, name, "host"), "new");
  });

  it("is each function's own, and each version's", async () => {
    // Given two functions and a version of the first, all on one port, and a
    // parameter only the first has read.
    const simAws = new SimAws();
    const first = await parametersSecretsFunctionFactory.make({}, { simAws });
    const second = await parametersSecretsFunctionFactory.make({}, { simAws });
    const { Version } = await simAws
      .lambda()
      .publishVersion(new PublishVersionCommand({ FunctionName: first }));
    await putParameter(simAws, "host", "old");
    await readParameter(simAws, first, "host");

    // When the parameter changes and all three read it at once.
    await putParameter(simAws, "host", "new");
    const read = await Promise.all(
      [first, second, `${first}:${Version}`].map(
        async (name) => await readParameter(simAws, name, "host"),
      ),
    );

    // Then only the first has the old value.
    assertIdentical(read.join(","), "old,new,new");
  });
});
