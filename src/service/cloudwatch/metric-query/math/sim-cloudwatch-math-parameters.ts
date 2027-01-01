import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";

/** The functions that take more than one parameter, and the most they take. */
const most: ReadonlyMap<string, number> = new Map([
  ["IF", 3],
  ["FILL", 2],
]);

/**
 * Refuse a call given more parameters than its function takes.
 */
export function refuseExtraSimCloudWatchParameters(
  name: string,
  count: number,
): void {
  const limit = most.get(name) ?? 1;

  if (count > limit) {
    throw simCloudWatchMathError(
      `${name} takes at most ${limit} parameter${limit === 1 ? "" : "s"}, ` +
        `and it was given ${count}.`,
    );
  }
}
