import path from "node:path";
import { readFile, readdir, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { constants, deflateRaw } from "node:zlib";
import { BoundedMemo } from "../../../../util/memo/bounded-memo.js";
import { SimZipArchiveBuilder } from "../../../../util/zip/zip-archive-builder.js";

const deflateRawAsync = promisify(deflateRaw);

/**
 * How many zipped asset directories one process holds on to.
 *
 * An archive can be tens of megabytes, and a watched CDK app stages a new
 * directory for every build of a function.
 */
const maximumCachedArchives = 16;

interface CachedArchive {
  bytes?: Promise<Uint8Array> | undefined;
}

interface ZippedFile {
  readonly archivePath: string;
  readonly content: Buffer;
  readonly deflated: Buffer;
}

const cachedArchives = new BoundedMemo<CachedArchive>(maximumCachedArchives);

/**
 * Zip a CDK asset directory into Lambda-readable archive bytes.
 *
 * Entries are sorted so the same asset directory always produces the same
 * archive bytes, as a content-addressed CDK asset should.
 *
 * The archive is kept and handed out again while the directory's files stay as
 * they were. A test suite deploys the same cloud assembly into one simulation
 * after another, and a template reload publishes every asset it names. Callers
 * share the bytes and must leave them unmodified.
 */
export async function zipSimCdkAssetDirectory(
  directoryPath: string,
): Promise<Uint8Array> {
  const archivePaths = await assetArchivePaths(directoryPath);
  const cached = cachedArchives.getOrCreate(
    await directoryFingerprint(directoryPath, archivePaths),
    (): CachedArchive => ({}),
  );

  cached.bytes ??= zipFiles(directoryPath, archivePaths);

  try {
    return await cached.bytes;
  } catch (error) {
    // The next deployment reads the directory again.
    cached.bytes = undefined;
    throw error;
  }
}

/**
 * Zip the files, compressing them on the thread pool.
 *
 * Bundled handlers and their source maps run to tens of megabytes. The fastest
 * compression level takes about a third of the default level's time and comes
 * out around 15% larger.
 */
async function zipFiles(
  directoryPath: string,
  archivePaths: readonly string[],
): Promise<Uint8Array> {
  const deflating: Promise<ZippedFile>[] = [];

  for (const archivePath of archivePaths) {
    // oxlint-disable-next-line security/detect-non-literal-fs-filename, no-await-in-loop -- one open file per asset, since every asset in a manifest is zipped at once
    const content = await readFile(path.join(directoryPath, archivePath));
    deflating.push(deflateFile(archivePath, content));
  }

  const files = await Promise.all(deflating);
  const builder = new SimZipArchiveBuilder();
  for (const file of files) {
    builder.addDeflatedFile(file.archivePath, file.content, file.deflated);
  }

  return builder.toBytes();
}

async function deflateFile(
  archivePath: string,
  content: Buffer,
): Promise<ZippedFile> {
  return {
    archivePath,
    content,
    deflated: await deflateRawAsync(content, {
      level: constants.Z_BEST_SPEED,
    }),
  };
}

/**
 * What identifies a directory's present contents: every file in it, with its
 * size and when it last changed.
 */
async function directoryFingerprint(
  directoryPath: string,
  archivePaths: readonly string[],
): Promise<string> {
  const files = await Promise.all(
    archivePaths.map(async (archivePath) => {
      // oxlint-disable-next-line security/detect-non-literal-fs-filename
      const { size, mtimeMs, ctimeMs } = await stat(
        path.join(directoryPath, archivePath),
      );
      return [archivePath, size, mtimeMs, ctimeMs];
    }),
  );

  return JSON.stringify([path.resolve(directoryPath), files]);
}

/**
 * The archive-relative paths of every file in a CDK asset directory, in a
 * stable order and using zip forward-slash separators.
 */
async function assetArchivePaths(
  directoryPath: string,
): Promise<readonly string[]> {
  // oxlint-disable-next-line security/detect-non-literal-fs-filename
  const entries = await readdir(directoryPath, {
    recursive: true,
    withFileTypes: true,
  });

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(directoryPath, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/"),
    )
    .toSorted((left, right) => left.localeCompare(right));
}
