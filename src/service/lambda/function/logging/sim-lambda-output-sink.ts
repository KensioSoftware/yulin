/**
 * The console methods the Lambda runtime gives a log level to.
 */
export const simLambdaConsoleMethods = [
  "log",
  "info",
  "debug",
  "warn",
  "error",
  "trace",
] as const;

export type SimLambdaConsoleMethod = (typeof simLambdaConsoleMethods)[number];

/**
 * Something that records what a Lambda handler writes to its standard streams.
 *
 * Executable code is given one of these before it cold starts, so the streams
 * it hands function code tee into it. It is an interface rather than the log
 * writer itself so that the code path does not have to know that what it is
 * writing to is a log group.
 */
export interface SimLambdaOutputSink {
  /**
   * Record a chunk of output, which need not be a whole line.
   */
  write(chunk: string): void;

  /**
   * Record a console call as a structured record of its own.
   *
   * A sink recording plain text leaves this out, and is written the text the
   * call formats to.
   */
  readonly print?:
    | ((method: SimLambdaConsoleMethod, arguments_: readonly unknown[]) => void)
    | undefined;
}

/**
 * A sink that records nothing.
 *
 * Code that was never given one writes to the host streams and nowhere else,
 * which is what a function built standalone, outside a SimAws instance, does.
 */
export const simLambdaNoOutputSink: SimLambdaOutputSink = {
  write: (): void => {
    // Nothing is recording.
  },
};
