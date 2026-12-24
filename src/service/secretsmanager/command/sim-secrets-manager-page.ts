import {
  SimSecretsManagerInvalidNextTokenException,
  SimSecretsManagerInvalidParameterException,
} from "../error/sim-secrets-manager.error.js";

const defaultMaxMaxResults = 100;

/**
 * The paging fields a listing request carries.
 */
export interface SimSecretsManagerPageInput {
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

/**
 * One page of a listing, and the token that reaches the next one.
 *
 * The most results a request may ask for is also how many it gets when it does
 * not say.
 */
export class SimSecretsManagerPage<Item> {
  public readonly items: readonly Item[];
  public readonly nextToken: string | undefined;

  constructor(
    listed: readonly Item[],
    input: SimSecretsManagerPageInput,
    maxMaxResults: number = defaultMaxMaxResults,
  ) {
    const maxResults = SimSecretsManagerPage.maxResults(
      input.MaxResults,
      maxMaxResults,
    );
    const startIndex = SimSecretsManagerPage.startIndex(
      input.NextToken,
      listed.length,
    );
    const nextIndex = startIndex + maxResults;

    this.items = listed.slice(startIndex, nextIndex);
    this.nextToken = SimSecretsManagerPage.tokenFor(nextIndex, listed.length);
  }

  private static maxResults(
    requested: number | undefined,
    maxMaxResults: number,
  ): number {
    const maxResults = requested ?? maxMaxResults;

    if (
      !Number.isSafeInteger(maxResults) ||
      maxResults < 1 ||
      maxResults > maxMaxResults
    ) {
      throw new SimSecretsManagerInvalidParameterException(
        `MaxResults must be a whole number between 1 and ${String(maxMaxResults)}`,
      );
    }

    return maxResults;
  }

  /**
   * Read a continuation token as its offset into the listing.
   *
   * Tokens are the canonical non-negative integer representation this command
   * emits, so anything else is rejected rather than silently starting again
   * from the beginning. An offset past the end of the list is rejected for the
   * same reason: no such token is ever issued, so answering one with an empty
   * page would be answering a question that was never validly asked.
   */
  private static startIndex(
    nextToken: string | undefined,
    listedCount: number,
  ): number {
    if (nextToken === undefined) {
      return 0;
    }

    const startIndex = Number(nextToken);

    if (
      !Number.isSafeInteger(startIndex) ||
      startIndex < 0 ||
      startIndex >= listedCount ||
      String(startIndex) !== nextToken
    ) {
      throw new SimSecretsManagerInvalidNextTokenException(
        "NextToken is not a token this simulation issued",
      );
    }

    return startIndex;
  }

  private static tokenFor(
    nextIndex: number,
    listedCount: number,
  ): string | undefined {
    if (nextIndex >= listedCount) {
      return undefined;
    }

    return String(nextIndex);
  }
}
