/**
 * What a pattern found in a log event it matched.
 */
export interface SimLogsPatternMatch {
  /**
   * The fields the pattern names, keyed as `TestMetricFilter` reports them.
   */
  readonly extractedValues: Readonly<Record<string, string>>;

  /**
   * The value of a field of the event, by a reference such as `$.latency` or
   * `$bytes`. Undefined where the event has no such value.
   */
  read(reference: string): string | undefined;
}

/**
 * One of the filter pattern syntaxes, compiled.
 */
export interface SimLogsCompiledPattern {
  /**
   * How many regular expressions the pattern carries.
   */
  readonly regexCount: number;

  /**
   * Match a log event message.
   */
  match(message: string): SimLogsPatternMatch | undefined;

  /**
   * Refuse a field reference this pattern could never give a value for.
   */
  checkReference(reference: string): void;
}
