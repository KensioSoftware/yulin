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
 * previous read. File contents are never opened. Every difference is reported,
 * including one the watch has reported too, and the caller settles the two into
 * one change.
 */
export class SimWatchDirectoryPoll {
  private readonly directoryPath: string;
  private readonly intervalMs: number;
  private readonly onChanged: () => void;
  private state: DirectoryState = new Map();
  private wantedSoon = false;
  private reading = false;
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
   * therefore a change from it, and that is the write a new watch can lose. A
   * directory that cannot be listed yet starts out empty, and being able to
   * list it later is a change.
   */
  start(): void {
    this.state = readStateSync(this.directoryPath);
    this.running = true;
    this.schedule(this.intervalMs);
  }

  /**
   * Bring the next read forward, because the watch has reported a change.
   *
   * The read finds the same change and reports it while the burst it belongs to
   * is still settling, which keeps it to one reload. A slow directory left to
   * its usual rest would find it after the reload.
   *
   * Each call puts the read back to one interval from now, and a long build is
   * read once it pauses.
   */
  readSoon(): void {
    this.wantedSoon = true;

    if (this.running && !this.reading) {
      this.schedule(this.intervalMs);
    }
  }

  /**
   * Stop reading, so nothing is left holding the process open.
   */
  close(): void {
    this.running = false;
    clearTimeout(this.timer);
  }

  private schedule(waitMs: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.poll();
    }, waitMs);
  }

  private async poll(): Promise<void> {
    const startedAt = performance.now();
    this.wantedSoon = false;
    this.reading = true;
    const state = await readState(this.directoryPath);
    this.reading = false;

    if (!this.running) {
      return;
    }

    if (state !== undefined && !sameState(this.state, state)) {
      this.state = state;
      this.onChanged();
    }

    this.schedule(this.restMs(performance.now() - startedAt));
  }

  /**
   * How long to wait before the next read. An event that arrived during the
   * last one may be for a file it had already passed.
   */
  private restMs(tookMs: number): number {
    return this.wantedSoon
      ? this.intervalMs
      : Math.max(this.intervalMs, tookMs * restPerRead);
  }
}

function readStateSync(directoryPath: string): DirectoryState {
  try {
    // oxlint-disable-next-line security/detect-non-literal-fs-filename
    const entries = readdirSync(directoryPath, {
      recursive: true,
      withFileTypes: true,
    });

    return stateOf(
      entries.map((entry) => {
        const entryPath = pathOf(entry);

        // oxlint-disable-next-line security/detect-non-literal-fs-filename
        return [entryPath, lstatSync(entryPath)];
      }),
    );
  } catch {
    return new Map();
  }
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
  entries: readonly (readonly [string, Stats])[],
): DirectoryState {
  return new Map(
    entries.map(([entryPath, stats]) => [entryPath, signatureOf(stats)]),
  );
}

/**
 * What an entry looks like on disk. A directory's own modification time is left
 * out, because the entries inside it already say what changed there.
 */
function signatureOf(stats: Stats): string {
  if (stats.isDirectory()) {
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
