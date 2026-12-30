import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import type { SimAws } from "../../src/index.js";
import { repositoryPath } from "../../src/util/filesystem/path.js";
import { TemporaryDirectory } from "../../src/util/filesystem/temporary-directory.js";
import { assertNotNull } from "../../src/util/type-guard/defined.js";
import { jsonStringify } from "../../src/util/type-guard/json.js";

const yulin = repositoryPath("src/index.js");
const yulinServe = repositoryPath("src/serve/index.js");

/**
 * How TypeScript is loaded into the process the dev script runs in.
 *
 * `node --import`, rather than the `tsx` binary, because that binary is a
 * wrapper around a second process. A signal sent to it reaches the script, but
 * what the parent then reads is the wrapper's own exit status, and a wrapper
 * that was signalled reports 143 however cleanly the script it was wrapping
 * closed. Since the exit code is most of what these tests assert, nothing may
 * stand between the script and the signal.
 *
 * Resolved through tsx's export map rather than reached for as a path under
 * node_modules, because the script runs with its own project directory as the
 * working directory, where a bare `tsx` would not resolve.
 */
const tsxLoader = import.meta.resolve("tsx");

/**
 * How long a dev script is given to serve, hold and then close everything.
 *
 * A real process, spawned through `tsx`, importing what a dev script imports.
 * Reaching it means something was left holding the event loop, so the wait is
 * generous enough for a loaded CI runner and the failure is the point. Loading
 * the source through `tsx` has taken 19 seconds there. This has to stay below
 * the 90 seconds vitest.config.ts gives a local test, so that a script that
 * hangs is killed and its output reported.
 */
const runTimeoutMs = 60_000;

interface RunOptions {
  readonly signal?: NodeJS.Signals;
}

export interface ScriptRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
}

/**
 * A throwaway project for a dev script that serves a simulated environment.
 *
 * The template and the mounted directory are real files, because what is being
 * tested is the open filesystem handles a watch on them holds, and the script
 * is run as a real process, because nothing else can say whether it exits.
 */
export class ServedProject {
  private readonly directory = new TemporaryDirectory();

  /**
   * Write the files a served environment is built from.
   */
  static async of(): Promise<ServedProject> {
    const project = new ServedProject();
    await project.directory.writeFile(
      "Stack.template.json",
      jsonStringify({ Resources: {} }),
    );
    // oxlint-disable-next-line security/detect-non-literal-fs-filename
    await mkdir(project.mountPath(), { recursive: true });

    return project;
  }

  /**
   * The synthesized template a Stack is deployed from.
   */
  templatePath(): string {
    return this.directory.join("Stack.template.json");
  }

  /**
   * The built directory a Bucket is mounted on.
   */
  mountPath(): string {
    return this.directory.join("public");
  }

  /**
   * Deploy the watched template and mount the watched directory.
   */
  async hold(simAws: SimAws, reload: { reload: () => void }): Promise<void> {
    await simAws
      .cloudFormation()
      .deployTemplateFile({ templatePath: this.templatePath(), watch: true });
    await simAws.s3().createBucket({ input: { Bucket: "site" } });
    simAws.s3().mountBucketFilesystem("site", this.mountPath(), { reload });
  }

  /**
   * Write the dev script this project is run as.
   */
  async writeScript(source: string): Promise<void> {
    await this.directory.writeFile("dev.ts", source);
  }

  /**
   * Run the dev script as a process of its own, and wait for it to exit.
   *
   * A run that has to be killed is a failure rather than a result: the whole
   * point of it is that the process ended on its own.
   */
  async run(options: RunOptions = {}): Promise<ScriptRun> {
    const child = spawn(
      process.execPath,
      ["--import", tsxLoader, this.directory.join("dev.ts")],
      {
        cwd: this.directory.path(),
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const output = { stdout: "", stderr: "" };
    let signalled = false;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output.stdout += chunk;

      // Once, on the first chunk saying the script is up. What is read is
      // everything written so far, which goes on saying "watching " for the
      // rest of the run, so without the flag every later chunk — the "closed"
      // the script prints on its way out, among them — sends another signal at
      // a script that has already given its handlers up.
      if (
        signalled ||
        options.signal === undefined ||
        !output.stdout.includes("watching ")
      ) {
        return;
      }

      signalled = true;
      child.kill(options.signal);
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      output.stderr += chunk;
    });

    const giveUp = setTimeout(() => {
      child.kill("SIGKILL");
    }, runTimeoutMs);

    const code = await new Promise<number | null>((resolve) => {
      child.on("exit", resolve);
    });
    clearTimeout(giveUp);

    assertNotNull(
      code,
      `The process did not exit on its own. It said: ${output.stdout} ${output.stderr}`,
    );

    return { ...output, code };
  }
}

/**
 * A dev script that closes what it is holding once, and is expected to end.
 */
export function closingScript(project: ServedProject): string {
  return `${servingSource(project)}
await srv.close();
console.log("closed");
`;
}

/**
 * The same script, asking for the signal handler rather than writing one.
 *
 * The handler goes on before the script says it is up, because saying it is up
 * is what the run takes as its cue to signal. A handler installed after that
 * line can miss the signal it was there for, and a Node process with no SIGTERM
 * handler is terminated by the default action: the run then sees a process
 * killed by a signal rather than one that exited on its own.
 */
export function signalledScript(project: ServedProject): string {
  return servingSource(
    project,
    `srv.closeOnSignal();
process.on("exit", () => {
  console.log("closed");
});`,
  );
}

/**
 * A dev script up to the point where it is holding everything Yulin can hold:
 * a port, a DNS port, live reload, a watched template and a watched mount.
 *
 * Anything the script has to have in place before it can be signalled goes in
 * `beforeAnnouncing`, since the line after it is the one that invites the
 * signal.
 */
function servingSource(project: ServedProject, beforeAnnouncing = ""): string {
  return `import { SimAws } from ${JSON.stringify(yulin)};
import { serveSimAws } from ${JSON.stringify(yulinServe)};

const simAws = new SimAws();
const srv = await serveSimAws({ simAws, port: 0, liveReload: true });

await simAws.cloudFormation().deployTemplateFile({
  templatePath: ${JSON.stringify(project.templatePath())},
  watch: true,
});
await simAws.s3().createBucket({ input: { Bucket: "site" } });
simAws.s3().mountBucketFilesystem("site", ${JSON.stringify(project.mountPath())}, {
  reload: srv,
});

${beforeAnnouncing}

console.log(
  "watching " +
    String(
      simAws.cloudFormation().watchedTemplateFiles().length +
        simAws.s3().watchedMountedDirectories().length,
    ),
);
`;
}
