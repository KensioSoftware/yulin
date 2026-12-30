/**
 * Map items asynchronously with a limit on how many are in progress at once,
 * giving the results in the order of the items.
 *
 * The first failure rejects the whole call.
 */
export async function mapWithLimit<Item, Result>(
  items: readonly Item[],
  limit: number,
  mapItem: (item: Item) => Promise<Result>,
): Promise<readonly Result[]> {
  const results = new Map<number, Result>();
  const remaining = items.entries();

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      // Every worker draws from the same iterator, so each item is taken once.
      for (const [index, item] of remaining) {
        // oxlint-disable-next-line no-await-in-loop -- one item at a time per worker is the limit
        results.set(index, await mapItem(item));
      }
    }),
  );

  return [...results]
    .toSorted(([left], [right]) => left - right)
    .map(([, result]) => result);
}
