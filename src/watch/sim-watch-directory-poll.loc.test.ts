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

  it("reports a change made after the watch reported another", async () => {
    // Given a directory whose watch has just reported a change
    const polled = await PolledDirectory.of();

    try {
      polled.poll.readSoon();

      // When a file is written that the watch says nothing about
      await polled.write("index.html");

      // Then the write is reported, because the reload for the first change may
      // already have happened
      await polled.changes(1);
    } finally {
      polled.close();
    }
  });

  it("reports a directory that could not be listed at first", async () => {
    // Given a directory that is missing when the read starts, as one deleted by
    // a clean build is
    const polled = await PolledDirectory.of({ missing: true });

    try {
      // When it is built
      await polled.write("index.html");

      // Then the build is reported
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
