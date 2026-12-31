/**
 * Replace every whitespace character with a space and collapse runs of them.
 *
 * The set is WAF's own.
 */
export function simWafCompressWhitespace(value: string): string {
  return value.replaceAll(/[\f\n\r\t\v\u{20}\u{A0}]+/gu, " ");
}

/**
 * Undo what an attacker does to disguise a command line.
 */
export function simWafCommandLine(value: string): string {
  return simWafLowerCase(
    value
      .replaceAll(/["'\\^]/gu, "")
      .replaceAll(/[,;]/gu, " ")
      .replaceAll(/ {2,}/gu, " ")
      .replaceAll(/ (?=[(/])/gu, ""),
  );
}

/**
 * Undo what an attacker does to disguise a Unix command line.
 */
export function simWafUnixCommandLine(value: string): string {
  return spacedCommand(value.replaceAll(/["'\\]/gu, ""));
}

/**
 * Undo what an attacker does to disguise a Windows command line. One backslash
 * stays, and a path keeps its shape.
 */
export function simWafWindowsCommandLine(value: string): string {
  return spacedCommand(
    value.replaceAll(/\^\r?\n|["'^`]/gu, "").replaceAll(/\\+/gu, "\\"),
  );
}

/**
 * Remove repeated slashes, `.` segments, and the `..` segments that have a
 * segment before them to step back over.
 */
export function simWafNormalizePath(value: string): string {
  const isAbsolute = value.startsWith("/");
  const kept: string[] = [];

  for (const segment of value.split("/")) {
    if (segment === "..") {
      stepBack(kept, isAbsolute);
    } else if (segment !== "" && segment !== ".") {
      kept.push(segment);
    }
  }

  const root = isAbsolute ? "/" : "";
  const directory = kept.length > 0 && /\/\.{0,2}$/u.test(value) ? "/" : "";

  return `${root}${kept.join("/")}${directory}`;
}

/**
 * Normalize a path written with either kind of slash.
 */
export function simWafNormalizeWindowsPath(value: string): string {
  return simWafNormalizePath(value.replaceAll("\\", "/"));
}

/**
 * Convert the ASCII letters of a value to lower case.
 */
export function simWafLowerCase(value: string): string {
  return value.replaceAll(/[A-Z]+/gu, (letters) => letters.toLowerCase());
}

function stepBack(kept: string[], isAbsolute: boolean): void {
  if (kept.length > 0 && kept.at(-1) !== "..") {
    kept.pop();
  } else if (!isAbsolute) {
    kept.push("..");
  }
}

function spacedCommand(value: string): string {
  return simWafLowerCase(value.replaceAll(/[\t\n\v\f\r ]+/gu, " ").trim());
}
