import {
  AddTagsToStreamCommand,
  ListTagsForResourceCommand,
  ListTagsForStreamCommand,
  RemoveTagsFromStreamCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-kinesis";
import {
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKinesisInvalidArgumentException,
  SimKinesisLimitExceededException,
} from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

/**
 * As many tags as asked for, each with a key of its own.
 */
function tagsNumbering(count: number): Record<string, string> {
  return Object.fromEntries(
    Array.from({ length: count }, (_value, index) => [
      `tag-${index.toString().padStart(2, "0")}`,
      "orders",
    ]),
  );
}

describe("Tagging a simulated Kinesis stream", () => {
  it("adds, replaces and removes tags by stream name", async () => {
    // Given a stream carrying two tags.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    const kinesis = simAws.kinesis();
    await kinesis.addTagsToStream(
      new AddTagsToStreamCommand({
        StreamName: "orders",
        Tags: { team: "orders", stage: "test" },
      }),
    );

    // When one is given a new value and the other removed.
    await kinesis.addTagsToStream(
      new AddTagsToStreamCommand({
        StreamName: "orders",
        Tags: { team: "fulfilment" },
      }),
    );
    await kinesis.removeTagsFromStream(
      new RemoveTagsFromStreamCommand({
        StreamName: "orders",
        TagKeys: ["stage"],
      }),
    );

    // Then the stream carries the new value alone.
    const listed = await kinesis.listTagsForStream(
      new ListTagsForStreamCommand({ StreamName: "orders" }),
    );
    assertObjectEquals(listed.Tags, [{ Key: "team", Value: "fulfilment" }]);
    assertFalse(listed.HasMoreTags);
    assertIdentical(stream.tags["team"], "fulfilment");
  });

  it("reaches the same tags by resource ARN", async () => {
    // Given a stream tagged by its ARN.
    const simAws = new SimAws();
    const { arn: ResourceARN } = await simKinesisStreamFactory.make({}, simAws);
    const kinesis = simAws.kinesis();
    await kinesis.tagResource(
      new TagResourceCommand({
        ResourceARN,
        Tags: { team: "orders", stage: "test" },
      }),
    );

    // When one tag is taken off by the ARN.
    await kinesis.untagResource(
      new UntagResourceCommand({ ResourceARN, TagKeys: ["stage"] }),
    );

    // Then both listings report the tag that is left.
    const byArn = await kinesis.listTagsForResource(
      new ListTagsForResourceCommand({ ResourceARN }),
    );
    const byName = await kinesis.listTagsForStream(
      new ListTagsForStreamCommand({ StreamName: "orders" }),
    );
    assertObjectEquals(byArn.Tags, [{ Key: "team", Value: "orders" }]);
    assertObjectEquals(byName.Tags, byArn.Tags);
  });

  it("pages through a stream's tags", async () => {
    // Given a stream with three tags.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    const kinesis = simAws.kinesis();
    await kinesis.addTagsToStream(
      new AddTagsToStreamCommand({
        StreamName: "orders",
        Tags: tagsNumbering(3),
      }),
    );

    // When they are listed two at a time.
    const first = await kinesis.listTagsForStream(
      new ListTagsForStreamCommand({ StreamName: "orders", Limit: 2 }),
    );
    const second = await kinesis.listTagsForStream(
      new ListTagsForStreamCommand({
        StreamName: "orders",
        ExclusiveStartTagKey: first.Tags.at(-1)?.Key,
      }),
    );

    // Then the second page has the third tag, and says it is the last.
    assertArrayLength(first.Tags, 2);
    assertTrue(first.HasMoreTags);
    assertObjectEquals(second.Tags, [{ Key: "tag-02", Value: "orders" }]);
    assertFalse(second.HasMoreTags);
  });

  it("refuses a fifty-first tag", async () => {
    // Given a stream with as many tags as Kinesis allows.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    await simAws.kinesis().tagResource(
      new TagResourceCommand({
        ResourceARN: stream.arn,
        Tags: tagsNumbering(50),
      }),
    );

    // When one more is added.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().tagResource(
        new TagResourceCommand({
          ResourceARN: stream.arn,
          Tags: { team: "orders" },
        }),
      ),
    );

    // Then the stream is at its limit.
    assertInstanceOf(error, SimKinesisLimitExceededException);
  });

  it("refuses a request with nothing to change or no resource", async () => {
    // Given a stream.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);
    const kinesis = simAws.kinesis();

    // When requests leave out the tags, the keys and the ARN, and one asks for
    // a page of no tags.
    const refused = [
      async (): Promise<unknown> =>
        kinesis.addTagsToStream({ input: { StreamName: "orders", Tags: {} } }),
      async (): Promise<unknown> =>
        kinesis.removeTagsFromStream({ input: { StreamName: "orders" } }),
      async (): Promise<unknown> => kinesis.listTagsForResource({ input: {} }),
      async (): Promise<unknown> =>
        kinesis.listTagsForStream({
          input: { StreamName: "orders", Limit: 0 },
        }),
      async (): Promise<unknown> =>
        kinesis.listTagsForStream({
          input: { StreamName: "orders", Limit: 1.5 },
        }),
      async (): Promise<unknown> =>
        kinesis.listTagsForStream({
          input: { StreamName: "orders", ExclusiveStartTagKey: "" },
        }),
      async (): Promise<unknown> =>
        kinesis.removeTagsFromStream({
          input: { StreamName: "orders", TagKeys: ["aws:owner"] },
        }),
      async (): Promise<unknown> =>
        kinesis.removeTagsFromStream({
          input: {
            StreamName: "orders",
            TagKeys: Array.from({ length: 51 }, () => "team"),
          },
        }),
    ];

    // Then each is refused.
    for (const request of refused) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await assertThrowsErrorAsync(request);
      assertInstanceOf(error, SimKinesisInvalidArgumentException);
    }
  });

  it("takes off any tag it let on", async () => {
    // Given a stream with a tag whose key only looks like the reserved prefix.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    const key = "aw\u{17F}:owner";
    await simAws.kinesis().addTagsToStream(
      new AddTagsToStreamCommand({
        StreamName: "orders",
        Tags: { [key]: "orders" },
      }),
    );

    // When the tag is removed.
    await simAws.kinesis().removeTagsFromStream(
      new RemoveTagsFromStreamCommand({
        StreamName: "orders",
        TagKeys: [key],
      }),
    );

    // Then the stream has no tags.
    assertObjectEquals(stream.tags, {});
  });
});
