import {
  CreateAliasCommand,
  type CreateAliasCommandInput,
  GetAliasCommand,
  GetFunctionConfigurationCommand,
  InvokeCommand,
  ListAliasesCommand,
  UpdateAliasCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { publishChangedVersion } from "../../../../../test/lambda/changed-version.js";
import { twoVersionFunctionFactory } from "../../../../../test/lambda/two-version-function.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("a sim Lambda alias splitting its traffic", () => {
  async function executedVersions(
    simAws: SimAws,
    functionName: string,
    times: number,
  ): Promise<Set<string | undefined>> {
    const versions = new Set<string | undefined>();

    for (let count = 0; count < times; count += 1) {
      // Each invocation is decided on its own, so they run one by one.
      // eslint-disable-next-line no-await-in-loop
      const { ExecutedVersion, Payload } = await simAws
        .lambda()
        .invoke(
          new InvokeCommand({ FunctionName: functionName, Qualifier: "live" }),
        );
      versions.add(ExecutedVersion);
      assertIdentical(
        new TextDecoder().decode(Payload),
        JSON.stringify(ExecutedVersion),
      );
    }

    return versions;
  }

  async function refusedAlias(
    simAws: SimAws,
    input: Partial<CreateAliasCommandInput> & { FunctionName: string },
  ): Promise<Error> {
    return await assertThrowsErrorAsync(async () =>
      simAws.lambda().createAlias(
        new CreateAliasCommand({
          Name: "live",
          FunctionVersion: "1",
          ...input,
        }),
      ),
    );
  }

  it("runs both versions behind an evenly weighted alias", async () => {
    // Given an alias at version 1 that sends half its traffic to version 2.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        FunctionName: functionName,
        Name: "live",
        FunctionVersion: "1",
        RoutingConfig: { AdditionalVersionWeights: { "2": 0.5 } },
      }),
    );

    // When it is invoked often enough for both to come up.
    const versions = await executedVersions(simAws, functionName, 60);

    // Then each version ran, and the output named the one that did.
    assertTrue(versions.has("1"));
    assertTrue(versions.has("2"));
  });

  it("sends everything one way at the ends of the range", async () => {
    // Given an alias sending all its traffic to its additional version.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    const alias = { FunctionName: functionName, Name: "live" };
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        ...alias,
        FunctionVersion: "1",
        RoutingConfig: { AdditionalVersionWeights: { "2": 1 } },
      }),
    );
    const everything = await executedVersions(simAws, functionName, 10);

    // When the weight drops to nothing.
    await simAws.lambda().updateAlias(
      new UpdateAliasCommand({
        ...alias,
        RoutingConfig: { AdditionalVersionWeights: { "2": 0 } },
      }),
    );
    const nothing = await executedVersions(simAws, functionName, 10);

    // Then version 2 ran every time before, and version 1 every time after.
    assertObjectEquals([...everything], ["2"]);
    assertObjectEquals([...nothing], ["1"]);
  });

  it("reports the weights, and is listed under both versions", async () => {
    // Given a weighted alias.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    const weight = faker.number.float({ min: 0, max: 1, fractionDigits: 2 });
    const routing = { AdditionalVersionWeights: { "2": weight } };
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        FunctionName: functionName,
        Name: "live",
        FunctionVersion: "1",
        RoutingConfig: routing,
      }),
    );

    // When it is read back, and listed by its additional version.
    const alias = await simAws
      .lambda()
      .getAlias(
        new GetAliasCommand({ FunctionName: functionName, Name: "live" }),
      );
    const listed = await simAws.lambda().listAliases(
      new ListAliasesCommand({
        FunctionName: functionName,
        FunctionVersion: "2",
      }),
    );

    // Then both report the version it points at and the weight of the other.
    assertIdentical(alias.FunctionVersion, "1");
    assertObjectEquals(alias.RoutingConfig, routing);
    assertArrayLength(listed.Aliases, 1);
  });

  it("keeps its weights through other updates, until they are emptied", async () => {
    // Given a weighted alias.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    const alias = { FunctionName: functionName, Name: "live" };
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        ...alias,
        FunctionVersion: "1",
        RoutingConfig: { AdditionalVersionWeights: { "2": 0.1 } },
      }),
    );

    // When its description changes, and then the canary is promoted.
    const described = await simAws
      .lambda()
      .updateAlias(
        new UpdateAliasCommand({ ...alias, Description: faker.lorem.words() }),
      );
    const promoted = await simAws.lambda().updateAlias(
      new UpdateAliasCommand({
        ...alias,
        FunctionVersion: "2",
        RoutingConfig: { AdditionalVersionWeights: {} },
      }),
    );

    // Then the first update left the weights alone and the second removed them.
    assertObjectEquals(described.RoutingConfig, {
      AdditionalVersionWeights: { "2": 0.1 },
    });
    assertUndefined(promoted.RoutingConfig);
    assertObjectEquals(
      [...(await executedVersions(simAws, functionName, 5))],
      ["2"],
    );
  });

  it("answers for its own version to a read of its configuration", async () => {
    // Given an alias sending all its traffic to its additional version.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        FunctionName: functionName,
        Name: "live",
        FunctionVersion: "1",
        RoutingConfig: { AdditionalVersionWeights: { "2": 1 } },
      }),
    );

    // When the configuration behind the alias is read.
    const configuration = await simAws.lambda().getFunctionConfiguration(
      new GetFunctionConfigurationCommand({
        FunctionName: functionName,
        Qualifier: "live",
      }),
    );

    // Then it is the configuration of the version the alias points at.
    assertIdentical(configuration.Version, "1");
  });

  it("refuses weights that are not one version and a share", async () => {
    // Given a function with two versions.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    const refused = async (weights: Record<string, number>): Promise<Error> =>
      refusedAlias(simAws, {
        FunctionName: functionName,
        RoutingConfig: { AdditionalVersionWeights: weights },
      });

    // When aliases are created with weights real Lambda does not take.
    const tooMany = await refused({ "2": 0.1, "3": 0.1 });
    const tooHeavy = await refused({ "2": 1.1 });
    const latest = await refused({ $LATEST: 0.1 });
    const itself = await refused({ "1": 0.1 });
    const missing = await refused({ "9": 0.1 });

    // Then each is refused by name, and no alias is left behind.
    assertIdentical(tooMany.name, "InvalidParameterValueException");
    assertIdentical(tooHeavy.name, "ValidationException");
    assertIdentical(latest.name, "ValidationException");
    assertIdentical(itself.name, "InvalidParameterValueException");
    assertIdentical(missing.name, "ResourceNotFoundException");
    const { Aliases } = await simAws
      .lambda()
      .listAliases(new ListAliasesCommand({ FunctionName: functionName }));
    assertArrayEmpty(Aliases);
  });

  it("refuses two versions with execution roles of their own", async () => {
    // Given a third version published after the function changed role.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    await simAws.lambda().updateFunctionConfiguration(
      new UpdateFunctionConfigurationCommand({
        FunctionName: functionName,
        Role: `arn:aws:iam::111111111111:role/${faker.string.alpha(12)}`,
      }),
    );
    await simAws.backgroundTasksComplete();
    const third = await publishChangedVersion(simAws, functionName);

    // When an alias splits its traffic across the two roles.
    const error = await refusedAlias(simAws, {
      FunctionName: functionName,
      RoutingConfig: { AdditionalVersionWeights: { [third]: 0.1 } },
    });

    // Then it is refused, saying what the two have to share.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(error.message, "execution role");
  });
});
