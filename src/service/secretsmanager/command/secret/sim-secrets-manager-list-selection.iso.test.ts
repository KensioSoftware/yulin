import {
  CreateSecretCommand,
  type Filter,
  GetSecretValueCommand,
  ListSecretsCommand,
  type ListSecretsCommandInput,
  UpdateSecretCommand,
} from "@aws-sdk/client-secrets-manager";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";

/**
 * Three secrets made a minute apart, that each filter can tell apart.
 */
async function threeSecrets(): Promise<SimAws> {
  const simAws = new SimAws({
    clock: new SimFixedClock(new Date("2026-03-10T09:30:00Z")),
  });

  for (const input of [
    {
      Name: "prod/web",
      Description: "Session signing key",
      Tags: [{ Key: "Team", Value: "Storefront" }],
    },
    {
      Name: "prod/db",
      Description: "Orders database login",
      Tags: [{ Key: "Team", Value: "Orders" }],
    },
    { Name: "Dev/db", Tags: [{ Key: "Owner", Value: "Orders" }] },
  ]) {
    // oxlint-disable-next-line no-await-in-loop -- creation order matters
    await simAws
      .secretsManager()
      .createSecret(new CreateSecretCommand({ ...input, SecretString: "x" }));
    // oxlint-disable-next-line no-await-in-loop -- each has its own date
    await simAws.clock().advanceBy({ minutes: 1 });
  }

  return simAws;
}

async function listedNames(
  secretsManager: SimSecretsManager,
  input: ListSecretsCommandInput,
): Promise<readonly string[]> {
  const { SecretList: secrets = [] } = await secretsManager.listSecrets(
    new ListSecretsCommand(input),
  );

  return secrets.map((secret) => secret.Name ?? "");
}

describe("Filtering listed secrets", () => {
  it.each<[string, Filter[], string[]]>([
    [
      "a name prefix, minding its case",
      [{ Key: "name", Values: ["prod/", "dev/"] }],
      ["prod/web", "prod/db"],
    ],
    [
      "a description prefix, whatever its case",
      [{ Key: "description", Values: ["orders"] }],
      ["prod/db"],
    ],
    ["a tag key", [{ Key: "tag-key", Values: ["Own"] }], ["Dev/db"]],
    [
      "a tag value",
      [{ Key: "tag-value", Values: ["Orders"] }],
      ["prod/db", "Dev/db"],
    ],
    [
      "words anywhere",
      [{ Key: "all", Values: ["LOGIN database"] }],
      ["prod/db"],
    ],
    [
      "words run together",
      [{ Key: "all", Values: ["login_ordersDatabase"] }],
      ["prod/db"],
    ],
    [
      "a value that is not there",
      [{ Key: "name", Values: ["!prod/"] }],
      ["Dev/db"],
    ],
    [
      "every filter at once",
      [
        { Key: "tag-value", Values: ["Orders"] },
        { Key: "name", Values: ["prod/"] },
      ],
      ["prod/db"],
    ],
    [
      "a replica's primary Region, which no simulated secret has",
      [{ Key: "primary-region", Values: ["us-east-1"] }],
      [],
    ],
    [
      "a managing service, which no simulated secret has",
      [{ Key: "owning-service", Values: ["rds"] }],
      [],
    ],
  ])("matches on %s", async (_, filters, expected) => {
    // Given three secrets.
    const simAws = await threeSecrets();

    // When they are listed through the filters.
    const names = await listedNames(simAws.secretsManager(), {
      Filters: filters,
    });

    // Then only the matching secrets are listed.
    assertArrayEquals(names, expected);
  });

  it.each<[string, Filter[], string]>([
    ["no values", [{ Key: "name", Values: [] }], "between 1 and 10 Values"],
    ["no Values member", [{ Key: "name" }], "between 1 and 10 Values"],
    [
      "a character filters do not allow",
      [{ Key: "name", Values: ["prod*"] }],
      "Filter value 'prod*'",
    ],
    ["no key", [{ Key: undefined, Values: ["red"] }], "Filter Key 'undefined'"],
    [
      "an unknown key",
      [{ Key: "colour" as "name", Values: ["red"] }],
      "Filter Key 'colour'",
    ],
    [
      "too many filters",
      Array.from({ length: 11 }, () => ({ Key: "name", Values: ["a"] })),
      "at most 10 Filters",
    ],
  ])("refuses a request with %s", async (_, filters, reason) => {
    // Given three secrets.
    const simAws = await threeSecrets();

    // When they are listed with a filter Secrets Manager does not take.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .secretsManager()
        .listSecrets(new ListSecretsCommand({ Filters: filters })),
    );

    // Then the request is refused for it.
    assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });
});

describe("Sorting listed secrets", () => {
  it.each<[ListSecretsCommandInput, string[]]>([
    [{}, ["prod/web", "prod/db", "Dev/db"]],
    [{ SortOrder: "desc" }, ["Dev/db", "prod/db", "prod/web"]],
    [{ SortBy: "name" }, ["Dev/db", "prod/db", "prod/web"]],
    [{ SortBy: "last-changed-date" }, ["prod/db", "Dev/db", "prod/web"]],
    [
      { SortBy: "last-accessed-date", SortOrder: "desc" },
      ["prod/db", "prod/web", "Dev/db"],
    ],
  ])("lists by %j", async (input, expected) => {
    // Given three secrets, the oldest changed last and one of them read.
    const simAws = await threeSecrets();
    const secretsManager = simAws.secretsManager();
    await secretsManager.updateSecret(
      new UpdateSecretCommand({ SecretId: "prod/web", Description: "Changed" }),
    );
    await secretsManager.getSecretValue(
      new GetSecretValueCommand({ SecretId: "prod/db" }),
    );

    // When they are listed in an order.
    const names = await listedNames(secretsManager, input);

    // Then they come back in it.
    assertArrayEquals(names, expected);
  });

  it.each([{ SortBy: "size" as "name" }, { SortOrder: "up" as "asc" }])(
    "refuses %j",
    async (input) => {
      // Given three secrets.
      const simAws = await threeSecrets();

      // When an order Secrets Manager does not have is asked for.
      const error = await assertThrowsErrorAsync(async () =>
        simAws.secretsManager().listSecrets(new ListSecretsCommand(input)),
      );

      // Then the request is refused.
      assertInstanceOf(error, SimSecretsManagerInvalidParameterException);
      assertStringIncludes(error.message, "must be one of");
    },
  );
});
