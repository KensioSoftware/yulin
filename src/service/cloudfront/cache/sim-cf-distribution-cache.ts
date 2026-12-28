import { type SimClock, SimRealClock } from "../../../util/clock/sim-clock.js";
import { simCfInvalidationBatchCovers } from "../invalidation/sim-cf-invalidation-path.js";
import { SimCfCacheEntry } from "./sim-cf-cache-entry.js";
import { simCfCacheEntryKeyPath } from "./sim-cf-cache-entry-key-path.js";
import type { SimCfCacheLifetime } from "./sim-cf-cache-lifetime.js";

/**
 * An answer to hold, and how long to hold it for.
 */
interface SimCfCacheable {
  readonly response: Response;

  /**
   * The status the Origin answered with, which a custom error page can have
   * replaced on the response.
   */
  readonly originStatus: number;
  readonly lifetime: SimCfCacheLifetime;
}

/**
 * What one simulated Distribution has cached.
 *
 * Real CloudFront caches at each of its points of presence rather than once
 * per Distribution, which the edge in the key stands for. One cache holds an
 * entry per edge, and a request arriving at another edge misses.
 *
 * An entry expires on the simulation's clock. A test reaches the instant an
 * object goes stale by advancing simulated time, with no waiting. The expired
 * entry stays here for the Origin to be asked about, and until the Origin's
 * next answer replaces it. An invalidation clears an entry outright.
 */
export class SimCfDistributionCache {
  private readonly entries = new Map<string, SimCfCacheEntry>();
  private readonly clearedBatches: (readonly string[])[] = [];
  private readonly clock: SimClock;

  /**
   * A cache built standalone, outside a Distribution, falls back to the real
   * clock.
   */
  constructor(clock: SimClock = new SimRealClock()) {
    this.clock = clock;
  }

  /**
   * The entry held under a key, expired or not.
   */
  entry(key: string): SimCfCacheEntry | undefined {
    return this.entries.get(key);
  }

  /**
   * Cache a response under a key, and hand back one to carry on with.
   *
   * Storing reads the response's body, which can only happen once. The
   * response the caller continues with is built from the bytes stored.
   */
  async store(key: string, cacheable: SimCfCacheable): Promise<Response> {
    const storedAt = this.clock.now();
    const entry = new SimCfCacheEntry({
      ...cacheable,
      body: new Uint8Array(await cacheable.response.arrayBuffer()),
      storedAt,
    });

    this.entries.set(key, entry);

    return entry.toResponse();
  }

  /**
   * Forget the entry held under a key.
   */
  forget(key: string): void {
    this.entries.delete(key);
  }

  /**
   * Forget every entry an invalidation's paths name, at every edge.
   *
   * The path an entry was cached under is read back out of its key, so
   * matching a batch costs a pass over the keys rather than a second map from
   * path to entry. Nothing here is keyed on the edge, because an invalidation
   * reaches every point of presence rather than the one a viewer happened to
   * arrive at.
   */
  clearPaths(paths: readonly string[]): void {
    this.clearedBatches.push(paths);

    for (const key of this.entries.keys()) {
      if (covers(paths, key)) {
        this.entries.delete(key);
      }
    }
  }

  /**
   * How many batches of paths have been cleared, which a fetch notes as it
   * starts.
   */
  get clearedCount(): number {
    return this.clearedBatches.length;
  }

  /**
   * Whether a batch cleared since that count names a key.
   *
   * An answer the Origin gave before an invalidation may be the very object the
   * invalidation was for, and is not stored after it.
   */
  isClearedSince(clearedCount: number, key: string): boolean {
    return this.clearedBatches
      .slice(clearedCount)
      .some((paths) => covers(paths, key));
  }
}

/**
 * Whether an invalidation's paths name the path in a key.
 */
function covers(paths: readonly string[], key: string): boolean {
  const path = simCfCacheEntryKeyPath(key);

  return path !== undefined && simCfInvalidationBatchCovers(paths, path);
}
