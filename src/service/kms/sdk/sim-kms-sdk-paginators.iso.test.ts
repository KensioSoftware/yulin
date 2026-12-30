import {
  CreateAliasCommand,
  CreateKeyCommand,
  KMSClient,
  paginateListAliases,
  paginateListKeys,
} from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertArrayLength,
  assertSetSize,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimSdk } from "../../../sdk/index.js";

describe("KMS paginators through the SDK", () => {
  it("gives an SDK paginator every key once", async () => {
    // Given more keys than fit on a page, behind an intercepted client.
    using simSdk = new SimSdk();
    simSdk.intercept(KMSClient);
    const client = new KMSClient({ region: "eu-west-2" });
    await Promise.all(
      Array.from(
        { length: 5 },
        async () => await client.send(new CreateKeyCommand({})),
      ),
    );

    // When the SDK pages through them two at a time.
    const pages = await Array.fromAsync(
      paginateListKeys({ client, pageSize: 2 }, {}),
      ({ Keys = [] }) => Keys.map(({ KeyId }) => KeyId),
    );

    // Then three pages cover them, with no key listed twice.
    assertArrayEquals(
      pages.map((page) => page.length),
      [2, 2, 1],
    );
    assertSetSize(new Set(pages.flat()), 5);
  });

  it("gives an SDK paginator every alias", async () => {
    // Given a key with more aliases than the default page of 50.
    using simSdk = new SimSdk();
    simSdk.intercept(KMSClient);
    const client = new KMSClient({ region: "eu-west-2" });
    const { KeyMetadata } = await client.send(new CreateKeyCommand({}));
    const TargetKeyId = KeyMetadata?.KeyId;
    const names = Array.from(
      { length: 51 },
      () => `alias/${faker.string.uuid()}`,
    );
    await Promise.all(
      names.map(async (AliasName) =>
        client.send(new CreateAliasCommand({ AliasName, TargetKeyId })),
      ),
    );

    // When the SDK pages through them.
    const pages = await Array.fromAsync(
      paginateListAliases({ client }, {}),
      ({ Aliases = [] }) => Aliases.map(({ AliasName }) => AliasName),
    );

    // Then two pages hold every alias, each of them once.
    assertArrayLength(pages, 2);
    assertArrayEquals(
      pages.flat().toSorted((a = "", b = "") => a.localeCompare(b)),
      names.toSorted((a, b) => a.localeCompare(b)),
    );
  });
});
