import { rm } from "node:fs/promises";
import { SimWatchDirectoryPoll } from "../../src/watch/sim-watch-directory-poll.js";
import { TemporaryDirectory } from "../../src/util/filesystem/temporary-directory.js";

const rootName = "public";

/**
 * A real directory with a real read on it, and no filesystem watch in front.
 */
export class PolledDirectory {
  readonly poll: SimWatchDirectoryPoll;

  private changed = 0;

  private constructor(private readonly directory: TemporaryDirectory) {
    this.poll = new SimWatchDirectoryPoll({
      directoryPath: directory.join(rootName),
      // Short, so a test asserting that nothing happened waits out several.
      intervalMs: 50,
      onChanged: (): void => {
        this.changed++;
      },
    });
    this.poll.start();
  }

  /**
   * Start reading a directory holding one nested file, or a missing one.
   */
  static async of({ missing = false } = {}): Promise<PolledDirectory> {
    const directory = new TemporaryDirectory();
    await directory.resolvePath();

    if (!missing) {
      await directory.writeFile([rootName, "about", "index.html"], "initial");
    }

    return new PolledDirectory(directory);
  }

  /**
   * Write a new file into the directory.
   */
  async write(name: string): Promise<void> {
    await this.directory.writeFile([rootName, name], "");
  }

  /**
   * Delete something in the directory, or the directory itself when no name is
   * given.
   */
  async remove(...names: string[]): Promise<void> {
    await rm(this.directory.join(rootName, ...names), { recursive: true });
  }

  /**
   * How many changes the read has reported.
   */
  changeCount(): number {
    return this.changed;
  }

  /**
   * Wait for so many changes to have been reported.
   */
  async changes(count: number, withinMs = 5000): Promise<void> {
    const giveUpAt = Date.now() + withinMs;

    while (this.changed < count) {
      if (Date.now() >= giveUpAt) {
        throw new Error(
          `Polled directory reported ${String(this.changed)} changes, expected ${String(count)}`,
        );
      }

      // oxlint-disable-next-line no-await-in-loop -- waiting on a real read
      await this.pause(20);
    }
  }

  /**
   * Give the read several turns to happen.
   */
  async pause(milliseconds = 400): Promise<void> {
    await new Promise((resolve) => {
      setTimeout(resolve, milliseconds);
    });
  }

  /**
   * Stop reading it, so nothing is left holding the test process open.
   */
  close(): void {
    this.poll.close();
  }
}
