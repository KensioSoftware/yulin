import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";
import { PolledDirectory } from "../../test/watch/polled-directory.js";

describe("SimWatchDirectoryPoll", () => {
  it("reports a file written as soon as the read has started", async () => {
    // Given a directory that has just started being read
    const polled = await PolledDirectory.of();

    try {
      // When a file is written into it straight away
      await polled.write("index.html");

      // Then the write is reported, once
      await polled.changes(1);
      await polled.pause();
      assertIdentical(polled.changeCount(), 1);
    } finally {
      polled.close();
    }
  });

  it("reports a file deleted from a nested directory", async () => {
    // Given a directory being read
    const polled = await PolledDirectory.of();

    try {
      // When a nested file is deleted
      await polled.remove("about", "index.html");

      // Then the deletion is reported
      await polled.changes(1);
    } finally {
      polled.close();
    }
  });

  it("stays quiet about a change the watch reported", async () => {
    // Given a directory being read
    const polled = await PolledDirectory.of();

    try {
      // When a file is written and the watch reports it
      polled.poll.reported();
      await polled.write("index.html");
      await polled.pause();

      // Then the read leaves it as the change the watch made of it
      assertIdentical(polled.changeCount(), 0);

      // And the next write is reported, since the watch said nothing about it
      await polled.write("next.html");
      await polled.changes(1);
    } finally {
      polled.close();
    }
  });

  it("finds a directory that was deleted and built again", async () => {
    // Given a directory that has been deleted, as a clean build starts by doing
    const polled = await PolledDirectory.of();

    try {
      await polled.remove();
      await polled.pause();

      // When it is built again
      const before = polled.changeCount();
      await polled.write("index.html");

      // Then the build is reported
      await polled.changes(before + 1);
    } finally {
      polled.close();
    }
  });

  it("stops reading a directory it has been closed on", async () => {
    // Given a directory that is no longer being read
    const polled = await PolledDirectory.of();
    polled.close();

    // When a file is written into it
    await polled.write("index.html");
    await polled.pause();

    // Then nothing is reported
    assertIdentical(polled.changeCount(), 0);
  });
});
