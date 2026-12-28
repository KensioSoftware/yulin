import {
  SimKmsInvalidMarkerException,
  SimKmsValidationException,
} from "../error/sim-kms.error.js";

/**
 * What every KMS listing takes to page through it.
 */
export interface SimKmsPageInput {
  readonly Limit?: number | undefined;
  readonly Marker?: string | undefined;
}

/**
 * How many items a listing returns when it is not told, and at the most.
 */
export interface SimKmsPageSize {
  readonly byDefault: number;
  readonly most: number;
}

/**
 * One page of a KMS listing, and the marker that reaches the next one.
 */
export class SimKmsPage<Item> {
  public readonly items: readonly Item[];

  /**
   * How the response says whether there is more to come.
   */
  public readonly continuation: {
    readonly Truncated: boolean;
    readonly NextMarker?: string;
  };

  constructor(
    listed: readonly Item[],
    input: SimKmsPageInput | undefined,
    size: SimKmsPageSize,
  ) {
    const start = SimKmsPage.start(input?.Marker, listed.length);
    const end = start + SimKmsPage.limit(input?.Limit, size);

    this.items = listed.slice(start, end);
    this.continuation =
      end < listed.length
        ? { Truncated: true, NextMarker: String(end) }
        : { Truncated: false };
  }

  private static limit(
    limit: number | undefined,
    { byDefault, most }: SimKmsPageSize,
  ): number {
    const asked = limit ?? byDefault;

    if (!Number.isSafeInteger(asked) || asked < 1 || asked > most) {
      throw new SimKmsValidationException(
        `Limit must be a whole number between 1 and ${String(most)}`,
      );
    }

    return asked;
  }

  /**
   * Read a marker as its offset into the listed items, which is all the
   * markers this simulation issues hold.
   */
  private static start(marker: string | undefined, listed: number): number {
    if (marker === undefined) {
      return 0;
    }

    const start = Number(marker);

    if (!/^[1-9]\d*$/v.test(marker) || start > listed) {
      throw new SimKmsInvalidMarkerException(
        `Marker '${marker}' is not one this simulation issued`,
      );
    }

    return start;
  }
}
