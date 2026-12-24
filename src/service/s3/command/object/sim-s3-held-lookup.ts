/**
 * What looking something up came to, held until the caller may be told.
 *
 * A policy can decide on the tags of the Object a request names. The lookup
 * then has to run before the decision, and a denied caller must learn nothing
 * from how it went.
 */
export interface SimS3HeldLookup<T> {
  /** What was found, for the decision. A lookup that failed found nothing. */
  readonly found: T | undefined;
  /** Answer what was found, or raise the error the lookup ended in. */
  readonly reveal: () => T;
}

/**
 * Run a lookup and hold its outcome, whether it succeeds or fails.
 *
 * The operation goes on to use the value held here. A write landing after the
 * lookup leaves it reading the Object the decision was made on.
 */
export async function simS3HoldLookup<T>(
  look: () => Promise<T>,
): Promise<SimS3HeldLookup<T>> {
  try {
    const found = await look();

    return { found, reveal: () => found };
  } catch (error) {
    return {
      found: undefined,
      reveal: (): never => {
        throw error;
      },
    };
  }
}
