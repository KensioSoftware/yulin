import { CreateKeyCommand, ListKeysCommand } from "@aws-sdk/client-kms";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertFalse,
  assertInstanceOf,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  SimKmsInvalidMarkerException,
  SimKmsValidationException,
} from "../error/sim-kms.error.js";
import { SimKms } from "../sim-kms.js";

describe("KMS list paging", () => {
  async function createKeys(simKms: SimKms, count: number): Promise<void> {
    await Promise.all(
      Array.from(
        { length: count },
        async () => await simKms.createKey(new CreateKeyCommand({})),
      ),
    );
  }

  it("lists 100 keys unless told otherwise", async () => {
    // Given more keys than the default page.
    const simKms = new SimKms();
    await createKeys(simKms, 101);

    // When they are listed and followed.
    const first = await simKms.listKeys(new ListKeysCommand({}));
    const last = await simKms.listKeys(
      new ListKeysCommand({ Marker: first.NextMarker }),
    );

    // Then the first page says there is more, and the last does not.
    assertArrayLength(first.Keys ?? [], 100);
    assertTrue(first.Truncated ?? false);
    assertArrayLength(last.Keys ?? [], 1);
    assertFalse(last.Truncated ?? true);
    assertUndefined(last.NextMarker);
  });

  it.each([faker.word.noun(), "0", "2", "01"])(
    "refuses the marker %s, which it never issued",
    async (Marker) => {
      // Given one key.
      const simKms = new SimKms();
      await createKeys(simKms, 1);

      // When a marker from somewhere else is followed.
      const error = await assertThrowsErrorAsync(
        async () => await simKms.listKeys(new ListKeysCommand({ Marker })),
      );

      // Then KMS does not know it.
      assertInstanceOf(error, SimKmsInvalidMarkerException);
    },
  );

  it.each([0, 1001, 1.5])("refuses a Limit of %d", async (Limit) => {
    // Given a listing, when it is asked for that many keys.
    const error = await assertThrowsErrorAsync(
      async () => await new SimKms().listKeys(new ListKeysCommand({ Limit })),
    );

    // Then the request is not valid.
    assertInstanceOf(error, SimKmsValidationException);
  });
});
