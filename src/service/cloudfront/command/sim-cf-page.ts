import { SimCloudFrontInvalidArgument } from "../error/sim-cloudfront.error.js";

/**
 * How many items CloudFront puts on a page that asks for no number.
 */
const defaultMaxItems = 100;

/**
 * The paging a CloudFront listing is asked for.
 */
export interface SimCfPageRequest {
  readonly Marker?: string | undefined;
  readonly MaxItems?: number | undefined;
}

/**
 * One page of a CloudFront listing.
 */
export interface SimCfPage<T> {
  readonly items: readonly T[];
  readonly maxItems: number;

  /** The marker the next page is asked for with, where there is one. */
  readonly nextMarker: string | undefined;
}

/**
 * Take one page from a listing.
 *
 * CloudFront's marker is the key of the last item on the page before. A page
 * starts at the item after it. A cleanup loop deletes that item before it asks
 * for the next page, and what is left is then listed from the start.
 */
export function simCfPage<T>(
  all: readonly T[],
  keyOf: (item: T) => string,
  { Marker: marker, MaxItems: maxItems = defaultMaxItems }: SimCfPageRequest,
): SimCfPage<T> {
  if (!Number.isSafeInteger(maxItems) || maxItems < 1) {
    throw new SimCloudFrontInvalidArgument(
      `MaxItems ${maxItems} is not a positive whole number`,
    );
  }

  const start = all.findIndex((item) => keyOf(item) === marker) + 1;
  const items = all.slice(start, start + maxItems);
  const last = items.at(-1);

  return {
    items,
    maxItems,
    nextMarker:
      last !== undefined && start + maxItems < all.length
        ? keyOf(last)
        : undefined,
  };
}

/**
 * The fields a listing reports about the page it answers with, beside the
 * items themselves.
 */
interface SimCfPageView {
  readonly Marker: string;
  readonly NextMarker?: string;
  readonly MaxItems: number;
  readonly IsTruncated: boolean;
  readonly Quantity: number;
}

/**
 * Describe a page the way a CloudFront listing does.
 */
export function simCfPageView(
  { Marker: marker = "" }: SimCfPageRequest,
  { items, maxItems, nextMarker }: SimCfPage<unknown>,
): SimCfPageView {
  return {
    Marker: marker,
    ...(nextMarker !== undefined && { NextMarker: nextMarker }),
    MaxItems: maxItems,
    IsTruncated: nextMarker !== undefined,
    Quantity: items.length,
  };
}
