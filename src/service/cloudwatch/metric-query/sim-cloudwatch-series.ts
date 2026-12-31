/**
 * The values of one query over a window, by the instant each period began.
 *
 * A period nothing was published into has no entry.
 */
export interface SimCloudWatchSeries {
  readonly label: string;
  readonly values: ReadonlyMap<number, number>;
}

/**
 * Every period of the window being queried, as the instant each begins.
 */
export type SimCloudWatchGrid = readonly number[];

/**
 * Make a series from points, in time order, without the points that have no
 * finite value.
 *
 * CloudWatch drops a point whose expression divides by zero.
 */
export function simCloudWatchSeries(
  label: string,
  points: Iterable<readonly [number, number | undefined]>,
): SimCloudWatchSeries {
  const values = [...points]
    .filter((point): point is [number, number] => Number.isFinite(point[1]))
    .toSorted(([left], [right]) => left - right);

  return { label, values: new Map(values) };
}

/**
 * The instants at least one of some series has a value for.
 */
export function simCloudWatchInstants(
  series: readonly SimCloudWatchSeries[],
): readonly number[] {
  return [...new Set(series.flatMap((one) => one.values.keys().toArray()))];
}
