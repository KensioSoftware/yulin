import { lstatSync, readdirSync, type Dirent, type Stats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";

interface SimWatchDirectoryPollProperties {
  readonly directoryPath: string;
  readonly intervalMs: number;
  readonly onChanged: () => void;
}

type DirectoryState = ReadonlyMap<string, string>;

// A read rests for this many times as long as it took, which keeps a directory
// of many thousands of files from being read continuously.
const restPerRead = 30;

/**
 * Notices a change anywhere under a directory by reading it.
 *
 * This is the directory counterpart of `SimWatchFilePoll`, and stands behind a
 * recursive filesystem watch for the same reason. macOS can drop a write that
 * lands while libuv is starting or rebuilding the process's FSEvents stream.
 * The watch stays open and reports no error.
 *
 * Every entry's size, modification time and inode are compared with the
 * previous read. File contents are never opened.
 */
export class SimWatchDirectoryPoll {
  private readonly directoryPath: string;
  private readonly intervalMs: number;
  private readonly onChanged: () => void;
  private state: DirectoryState = new Map();
  private reports = 0;
  private reportsRead = 0;
  private running = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(properties: SimWatchDirectoryPollProperties) {
    this.directoryPath = properties.directoryPath;
    this.intervalMs = properties.intervalMs;
    this.onChanged = properties.onChanged;
  }

  /**
   * Start reading the directory, and report it changing.
   *
   * The first read is synchronous. A write made as soon as this returns is
   * therefore a change from it, and that is the write a new watch can lose.
   */
  start(): void {
    this.state = readStateSync(this.directoryPath);
    this.running = true;
    this.schedule(this.intervalMs);
  }

  /**
   * Say that the watch has reported a change, so the next read to find one
   * takes it as the same change.
   *
   * This covers the next read only, whether or not that read finds anything.
   */
  reported(): void {
    this.reports++;
  }

  /**
   * Stop reading, so nothing is left holding the process open.
   */
  close(): void {
    this.running = false;
    clearTimeout(this.timer);
  }

  private schedule(waitMs: number): void {
    this.timer = setTimeout(() => {
      void this.poll();
    }, waitMs);
  }

  private async poll(): Promise<void> {
    const startedAt = performance.now();
    // Taken before reading. An event arriving during the read may be for a file
    // already passed over, which only the read after this one will find.
    const { reports } = this;

    const state = await readState(this.directoryPath);

    if (!this.running) {
      return;
    }

    if (state !== undefined) {
      const reported = this.reports > this.reportsRead;
      const changed = !sameState(this.state, state);
      this.reportsRead = reports;
      this.state = state;

      if (changed && !reported) {
        this.onChanged();
      }
    }

    const tookMs = performance.now() - startedAt;
    this.schedule(Math.max(this.intervalMs, tookMs * restPerRead));
  }
}

function readStateSync(directoryPath: string): DirectoryState {
  // oxlint-disable-next-line security/detect-non-literal-fs-filename
  const entries = readdirSync(directoryPath, {
    recursive: true,
    withFileTypes: true,
  });

  return stateOf(
    entries.map((entry) => {
      const entryPath = pathOf(entry);

      return [
        entryPath,
        // oxlint-disable-next-line security/detect-non-literal-fs-filename
        lstatSync(entryPath, { throwIfNoEntry: false }),
      ];
    }),
  );
}

/**
 * Read the directory without blocking, or answer undefined where it could not
 * be listed. A build that deletes its output before writing it again takes
 * directories away in the middle of a read, and the next read sees the result.
 */
async function readState(
  directoryPath: string,
): Promise<DirectoryState | undefined> {
  try {
    // oxlint-disable-next-line security/detect-non-literal-fs-filename
    const entries = await readdir(directoryPath, {
      recursive: true,
      withFileTypes: true,
    });

    return stateOf(
      await Promise.all(
        entries.map(async (entry): Promise<[string, Stats]> => {
          const entryPath = pathOf(entry);

          // oxlint-disable-next-line security/detect-non-literal-fs-filename
          return [entryPath, await lstat(entryPath)];
        }),
      ),
    );
  } catch {
    return undefined;
  }
}

function pathOf(entry: Dirent): string {
  return path.join(entry.parentPath, entry.name);
}

function stateOf(
  entries: readonly (readonly [string, Stats | undefined])[],
): DirectoryState {
  return new Map(
    entries.map(([entryPath, stats]) => [entryPath, signatureOf(stats)]),
  );
}

/**
 * What an entry looks like on disk. A directory's own modification time is left
 * out, because the entries inside it already say what changed there.
 */
function signatureOf(stats: Stats | undefined): string {
  if (stats === undefined || stats.isDirectory()) {
    return "";
  }

  return [stats.ino, stats.size, stats.mtimeMs].join(":");
}

function sameState(before: DirectoryState, after: DirectoryState): boolean {
  return (
    before.size === after.size &&
    after
      .entries()
      .every(([entryPath, signature]) => before.get(entryPath) === signature)
  );
}
