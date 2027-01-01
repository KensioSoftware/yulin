import { CreateKeyCommand } from "@aws-sdk/client-kms";
import {
  CreateSecretCommand,
  PutSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import { PutParameterCommand } from "@aws-sdk/client-ssm";
import { faker } from "@faker-js/faker";
import {
  assertIdentical,
  assertObjectMatches,
  assertStringIncludes,
  assertStringNotIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  extensionAnswer,
  parametersSecretsFunctionFactory,
} from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("AWS Parameters and Secrets Lambda extension endpoint", () => {
  const parameterPath = "/systemsmanager/parameters/get";
  const secretPath = "/secretsmanager/get";

  it.each(["", "/"])(
    "answers a parameter read on the path ending in %j",
    async (ending) => {
      // Given a function with the extension, and a parameter it may read.
      const simAws = new SimAws();
      const Name = `/app/${faker.string.alphanumeric(8)}`;
      const Value = faker.internet.domainName();
      await simAws
        .ssm()
        .putParameter(new PutParameterCommand({ Name, Value, Type: "String" }));
      const name = await parametersSecretsFunctionFactory.make({}, { simAws });

      // When the handler asks its own localhost for it.
      const answer = await extensionAnswer(simAws, name, {
        path: `${parameterPath}${ending}?name=${encodeURIComponent(Name)}`,
      });

      // Then the answer has GetParameter's response shape.
      assertIdentical(answer.statusCode, 200);
      assertObjectMatches(answer.body, {
        Parameter: { Name, Value, Type: "String", Version: 1 },
      });
    },
  );

  it("reads the version of a parameter the request names", async () => {
    // Given a parameter with two versions.
    const simAws = new SimAws();
    const Name = `/app/${faker.string.alphanumeric(8)}`;
    await simAws
      .ssm()
      .putParameter(
        new PutParameterCommand({ Name, Value: "first", Type: "String" }),
      );
    await simAws
      .ssm()
      .putParameter(
        new PutParameterCommand({ Name, Value: "second", Overwrite: true }),
      );
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When the handler asks for the first, with a label after it in the URL.
    const answer = await extensionAnswer(simAws, name, {
      path: `${parameterPath}?name=${Name}&version=1&label=live`,
    });

    // Then the selector that came first in the URL was the one used.
    assertObjectMatches(answer.body, { Parameter: { Value: "first" } });
  });

  it("decrypts a SecureString only where the request asks it to", async () => {
    // Given a SecureString.
    const simAws = new SimAws();
    const Name = `/app/${faker.string.alphanumeric(8)}`;
    const Value = faker.internet.password();
    await simAws
      .ssm()
      .putParameter(
        new PutParameterCommand({ Name, Value, Type: "SecureString" }),
      );
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When the handler asks for it with decryption and without.
    const path = `${parameterPath}?name=${Name}`;
    const decrypted = await extensionAnswer(simAws, name, {
      path: `${path}&withDecryption=true`,
    });
    const encrypted = await extensionAnswer(simAws, name, { path });

    // Then only the first has the plaintext.
    assertObjectMatches(decrypted.body, { Parameter: { Value } });
    assertIdentical(encrypted.statusCode, 200);
    assertStringNotIncludes(JSON.stringify(encrypted.body), Value);
  });

  it("answers a secret read, at the staging label the request names", async () => {
    // Given a secret whose value has been replaced.
    const simAws = new SimAws();
    const Name = `app/${faker.string.alphanumeric(8)}`;
    await simAws
      .secretsManager()
      .createSecret(new CreateSecretCommand({ Name, SecretString: "old" }));
    await simAws
      .secretsManager()
      .putSecretValue(
        new PutSecretValueCommand({ SecretId: Name, SecretString: "new" }),
      );
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When the handler asks for the current value and the previous one.
    const path = `${secretPath}?secretId=${encodeURIComponent(Name)}`;
    const current = await extensionAnswer(simAws, name, { path });
    const previous = await extensionAnswer(simAws, name, {
      path: `${path}&versionStage=AWSPREVIOUS`,
    });

    // Then each has GetSecretValue's response shape, with no SDK metadata.
    assertObjectMatches(current.body, {
      Name,
      SecretString: "new",
      VersionStages: ["AWSCURRENT"],
    });
    assertUndefined(current.body["$metadata"]);
    assertObjectMatches(previous.body, { SecretString: "old" });
  });

  it("answers a binary secret in base64", async () => {
    // Given a secret holding bytes.
    const simAws = new SimAws();
    const Name = `app/${faker.string.alphanumeric(8)}`;
    await simAws.secretsManager().createSecret(
      new CreateSecretCommand({
        Name,
        SecretBinary: new Uint8Array([104, 105]),
      }),
    );
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When the handler asks for it.
    const answer = await extensionAnswer(simAws, name, {
      path: `${secretPath}?secretId=${Name}`,
    });

    // Then the bytes are encoded as JSON can carry them.
    assertObjectMatches(answer.body, { SecretBinary: "aGk=" });
  });

  it("reads as the function's execution role", async () => {
    // Given a function whose role may read parameters and nothing else.
    const simAws = new SimAws();
    const Name = `app-${faker.string.alphanumeric(8)}`;
    await simAws
      .ssm()
      .putParameter(
        new PutParameterCommand({ Name, Value: "open", Type: "String" }),
      );
    await simAws
      .secretsManager()
      .createSecret(new CreateSecretCommand({ Name, SecretString: "closed" }));
    const name = await parametersSecretsFunctionFactory.make(
      { actions: ["ssm:GetParameter"] },
      { simAws },
    );

    // When the handler asks for one of each.
    const parameter = await extensionAnswer(simAws, name, {
      path: `${parameterPath}?name=${Name}`,
    });
    const secret = await extensionAnswer(simAws, name, {
      path: `${secretPath}?secretId=${Name}`,
    });

    // Then the secret is refused as the role is.
    assertIdentical(parameter.statusCode, 200);
    assertIdentical(secret.statusCode, 400);
    assertStringIncludes(
      String(secret.body["message"]),
      "secretsmanager:GetSecretValue",
    );
  });

  it("needs kms:Decrypt for a SecureString under a customer managed key", async () => {
    // Given a SecureString under the account's own key, and a role without
    // permission to decrypt.
    const simAws = new SimAws();
    const { KeyMetadata } = await simAws
      .kms()
      .createKey(new CreateKeyCommand({}));
    const Name = `/app/${faker.string.alphanumeric(8)}`;
    await simAws.ssm().putParameter(
      new PutParameterCommand({
        Name,
        Value: "hidden",
        Type: "SecureString",
        KeyId: KeyMetadata?.KeyId,
      }),
    );
    const name = await parametersSecretsFunctionFactory.make(
      { actions: ["ssm:GetParameter"] },
      { simAws },
    );

    // When the handler asks for it decrypted.
    const answer = await extensionAnswer(simAws, name, {
      path: `${parameterPath}?name=${Name}&withDecryption=true`,
    });

    // Then the decryption is what is refused.
    assertIdentical(answer.statusCode, 400);
    assertStringIncludes(String(answer.body["message"]), "kms:Decrypt");
  });

  it("names the error a failed read met", async () => {
    // Given a parameter that does not exist.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When the handler asks for it.
    const answer = await extensionAnswer(simAws, name, {
      path: `${parameterPath}?name=/absent`,
    });

    // Then the service's error is in the message.
    assertIdentical(answer.statusCode, 400);
    assertStringIncludes(String(answer.body["message"]), "ParameterNotFound");
  });

  it("refuses a request without the function's session token", async () => {
    // Given a function sending another token.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When it asks for a parameter.
    const answer = await extensionAnswer(simAws, name, {
      path: `${parameterPath}?name=/app/host`,
      token: faker.string.alphanumeric(20),
    });

    // Then the header is what the refusal names.
    assertIdentical(answer.statusCode, 401);
    assertStringIncludes(
      String(answer.body["message"]),
      "X-Aws-Parameters-Secrets-Token",
    );
  });

  it.each([
    ["another path", "/elsewhere", "GET", "/elsewhere"],
    ["another method", `${secretPath}?secretId=a`, "POST", "POST"],
    ["no parameter name", parameterPath, "GET", "name is required"],
    ["no secret id", `${secretPath}?secretId=`, "GET", "secretId is required"],
    [
      "an unknown query",
      `${secretPath}?secretId=a&versionId=b`,
      "GET",
      "versionId",
    ],
    ["an odd version", `${parameterPath}?name=a&version=x`, "GET", "version"],
    ["an empty label", `${parameterPath}?name=a&label=`, "GET", "label"],
    [
      "an odd flag",
      `${parameterPath}?name=a&withDecryption=1`,
      "GET",
      "withDecryption",
    ],
  ])("refuses a request with %s", async (_case, path, method, named) => {
    // Given a function with the extension.
    const simAws = new SimAws();
    const name = await parametersSecretsFunctionFactory.make({}, { simAws });

    // When it sends a request the extension does not take.
    const answer = await extensionAnswer(simAws, name, { path, method });

    // Then the refusal says what was wrong with it.
    assertIdentical(answer.statusCode, 400);
    assertStringIncludes(String(answer.body["message"]), named);
  });
});
