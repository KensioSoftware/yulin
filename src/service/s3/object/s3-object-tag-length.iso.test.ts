import { faker } from "@faker-js/faker/locale/en";
import { assertArrayLength, assertThrowsError } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimS3ObjectTagSet } from "./s3-object-tags.js";

describe("S3 Object tag lengths", () => {
  it("takes a key and a value as long as real S3 does", () => {
    // Given a key and a value at the documented limits.
    const tag = {
      Key: faker.string.alpha(128),
      Value: faker.string.alpha(256),
    };

    // When a request states them.
    const set = SimS3ObjectTagSet.from([tag], "PutObjectTaggingCommand");

    // Then the set holds the tag.
    assertArrayLength(set.tags, 1);
  });

  it.each([
    ["key", { Key: faker.string.alpha(129), Value: "" }],
    ["value", { Key: "team", Value: faker.string.alpha(257) }],
  ])("refuses a longer %s", (_half, tag) => {
    // Given a tag one character over a limit.
    // When a request states it.
    const refused = assertThrowsError(() => {
      SimS3ObjectTagSet.from([tag], "PutObjectTaggingCommand");
    });

    // Then the whole set is refused.
    expect(refused.name).toBe("InvalidTag");
  });
});
