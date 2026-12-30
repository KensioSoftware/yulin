#!/usr/bin/env -S pnpm tsx

/**
 * Replaces the modules `tsc` emitted into `dist/` with a few bundled ones.
 *
 * Yulin is thousands of small modules, and importing any part of it loads
 * nearly all of them. Node.js resolves, opens and links each file separately,
 * and a test runner that isolates its test files pays for that once per file.
 * Loading the same code from a bundle takes about a quarter of the time.
 *
 * Every module a consumer can load stays at the path it had, and the
 * declaration files are left as `tsc` wrote them. Code shared between exports
 * goes into chunks, which keeps one copy of each class however a consumer
 * reaches it. Dependencies stay external.
 */

import { build } from "esbuild";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { cloudFrontFunctionsJs2Oxlint } from "../../src/config/oxlint/index.js";

const projectRoot = path.resolve(import.meta.dirname, "../..");
const outputDirectory = path.join(projectRoot, "dist");

interface Manifest {
  readonly bin: Readonly<Record<string, string>>;
  readonly exports: Readonly<
    Record<string, string | { readonly import: string }>
  >;
}

/**
 * Every module something outside the package loads, relative to the project
 * root.
 *
 * Oxlint loads its plugin by the path the published config fragment gives,
 * and `package.json` has no export for that one.
 */
async function publishedModules(): Promise<readonly string[]> {
  const manifest = JSON.parse(
    await readFile(path.join(projectRoot, "package.json"), "utf8"),
  ) as Manifest;

  const exported = Object.values(manifest.exports).flatMap((target) =>
    typeof target === "string" ? [] : [target.import],
  );

  const oxlintPlugins = cloudFrontFunctionsJs2Oxlint.jsPlugins.map(
    (plugin) => plugin.specifier,
  );

  return [...exported, ...Object.values(manifest.bin), ...oxlintPlugins];
}

/** Removes what `tsc` emitted for the runtime, leaving the declarations. */
async function removeUnbundledModules(): Promise<void> {
  const entries = await readdir(outputDirectory, {
    recursive: true,
    withFileTypes: true,
  });
  const modules = entries.filter(
    (entry) => entry.isFile() && /\.(?:js|json)$/.test(entry.name),
  );

  await Promise.all(
    modules.map(async (entry) => {
      await rm(path.join(entry.parentPath, entry.name));
    }),
  );
}

async function main(): Promise<void> {
  const modules = await publishedModules();

  const { outputFiles } = await build({
    absWorkingDir: projectRoot,
    entryPoints: [...modules],
    outbase: outputDirectory,
    outdir: outputDirectory,
    chunkNames: "chunks/[name]-[hash]",
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node24",
    packages: "external",
    // Class names are visible behaviour. Error names are read from them, and
    // the bundler renames a class whose name another module also uses.
    keepNames: true,
    logLevel: "warning",
    write: false,
  });

  await removeUnbundledModules();
  await writeOutputs(outputFiles);

  // This runs inside `prepack`, and `npm pack --json` gives its own output on
  // stdout, so saying anything there would be parsed as part of it.
  console.error(
    `Bundled ${String(modules.length)} published modules into ${String(outputFiles.length)} files.`,
  );
}

async function writeOutputs(
  outputFiles: readonly {
    readonly path: string;
    readonly contents: Uint8Array;
  }[],
): Promise<void> {
  await mkdir(path.join(outputDirectory, "chunks"), { recursive: true });
  await Promise.all(
    outputFiles.map(async (file) => {
      await writeFile(file.path, file.contents);
    }),
  );
}

await main();
