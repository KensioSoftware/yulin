import type { SimCfCacheLifetime } from "./sim-cf-cache-lifetime.js";
import { simCfAgeHeaderName, simCfCacheAgeSec } from "./sim-cf-cache-status.js";

/**
 * The statuses HTTP gives no body, which a Response refuses to be built with
 * one for.
 */
const bodylessStatuses = new Set([101, 103, 204, 205, 304]);

interface SimCfCacheEntryProperties {
  readonly response: Response;
  readonly body: Uint8Array;
  readonly originStatus: number;
  readonly lifetime: SimCfCacheLifetime;
  readonly storedAt: Date;
}

/**
 * A response as a Distribution holds it.
 *
 * A Response body can be read once. What is stored is the bytes, and every
 * read builds a Response of its own from them. Two viewers served the same
 * entry get a body each.
 */
export class SimCfCacheEntry {
  /**
   * The status the Origin answered with when the entry was stored. A custom
   * error page can be held under another status.
   */
  public readonly originStatus: number;

  private readonly status: number;
  private readonly statusText: string;
  private readonly headers: Headers;
  private readonly body: Uint8Array;
  private readonly storedAt: Date;
  private readonly lifetime: SimCfCacheLifetime;

  #errorHeldUntil = 0;
  #isRevalidating = false;

  constructor(properties: SimCfCacheEntryProperties) {
    const { response } = properties;

    this.status = response.status;
    this.statusText = response.statusText;
    this.headers = new Headers(response.headers);
    this.body = properties.body;
    this.originStatus = properties.originStatus;
    this.storedAt = properties.storedAt;
    this.lifetime = properties.lifetime;
  }

  /**
   * Whether a request is answered from the entry with the Origin left unread.
   *
   * That is so until the entry expires. It is so again for a while after the
   * Origin failed to refresh it, since CloudFront holds off asking a failing
   * Origin for the `ErrorCachingMinTTL` of the error.
   */
  servesAlone(now: Date): boolean {
    return (
      this.isWithin(now, 0) ||
      (this.servesOnError(now) && now.getTime() < this.#errorHeldUntil)
    );
  }

  /**
   * Whether the expired entry may be served while a fresh answer is fetched.
   */
  servesWhileRevalidating(now: Date): boolean {
    return this.isWithin(now, this.lifetime.staleWhileRevalidateSec);
  }

  /**
   * Whether the expired entry may be served in place of an Origin's 5xx.
   */
  servesOnError(now: Date): boolean {
    return this.isWithin(now, this.lifetime.staleIfErrorSec);
  }

  /**
   * Serve the entry for a number of seconds without asking the Origin again,
   * after the Origin failed to refresh it.
   */
  holdForError(now: Date, seconds: number): void {
    this.#errorHeldUntil = now.getTime() + seconds * 1000;
  }

  /**
   * Run the one background fetch an expired entry needs. A request arriving
   * while it is under way starts no second one.
   */
  revalidation(
    refresh: () => Promise<void>,
  ): (() => Promise<void>) | undefined {
    if (this.#isRevalidating) {
      return undefined;
    }

    this.#isRevalidating = true;

    return async () => {
      try {
        await refresh();
      } finally {
        this.#isRevalidating = false;
      }
    };
  }

  /**
   * The conditional headers asking the Origin whether the entry has changed.
   * An error has none, since CloudFront fetches the object behind it afresh.
   */
  get conditionalHeaders(): Readonly<Record<string, string>> {
    if (this.originStatus >= 400) {
      return {};
    }

    const etag = this.headers.get("etag");
    const lastModified = this.headers.get("last-modified");

    return {
      ...(etag !== null && { "if-none-match": etag }),
      ...(lastModified !== null && { "if-modified-since": lastModified }),
    };
  }

  /**
   * The response the entry holds, as it was when it was stored.
   */
  toResponse(): Response {
    return new Response(bodylessStatuses.has(this.status) ? null : this.body, {
      status: this.status,
      statusText: this.statusText,
      headers: this.headers,
    });
  }

  /**
   * The response a viewer is served from the entry. It carries `Age`, counted
   * on the simulation's clock from the instant the entry was stored. An `Age`
   * the Origin sent is replaced, as CloudFront replaces one.
   */
  toAgedResponse(now: Date): Response {
    const response = this.toResponse();

    response.headers.set(
      simCfAgeHeaderName,
      String(simCfCacheAgeSec(this.storedAt, now)),
    );

    return response;
  }

  /**
   * Whether an instant falls before the end of the entry's TTL and this many
   * seconds more.
   */
  private isWithin(now: Date, extraSec: number): boolean {
    const heldSec = (now.getTime() - this.storedAt.getTime()) / 1000;

    return heldSec < this.lifetime.ttlSec + extraSec;
  }
}
