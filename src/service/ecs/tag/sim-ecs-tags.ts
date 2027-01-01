import type { SimEcsTag } from "../task-definition/sim-ecs-task-definition-parts.js";
import { isSimEcsReservedTagKey } from "./sim-ecs-tag-rules.js";

/**
 * The tags one simulated ECS resource carries.
 *
 * Clusters, task definitions, tasks and services all hold one of these. Tags
 * are the one part of any of them that `TagResource` and `UntagResource`
 * change after the resource exists, so they are kept apart from the rest.
 */
export class SimEcsTags {
  readonly #tags = new Map<string, SimEcsTag>();

  constructor(...declared: readonly (readonly SimEcsTag[] | undefined)[]) {
    for (const tags of declared) {
      this.put(tags ?? []);
    }
  }

  /** How many tags are held, leaving out the ones AWS put there itself. */
  get count(): number {
    return this.#tags
      .keys()
      .filter((key) => !isSimEcsReservedTagKey(key))
      .toArray().length;
  }

  /**
   * Add tags, replacing the value of any key already held.
   */
  put(tags: readonly SimEcsTag[]): void {
    for (const tag of tags) {
      this.#tags.set(tag.key ?? "", { ...tag });
    }
  }

  /**
   * Hold these tags and no others.
   */
  replace(tags: readonly SimEcsTag[] = []): void {
    this.#tags.clear();
    this.put(tags);
  }

  /**
   * Remove the tags with these keys. A key that is not held changes nothing.
   */
  remove(keys: readonly string[]): void {
    for (const key of keys) {
      this.#tags.delete(key);
    }
  }

  /**
   * Whether a tag with this key is held.
   */
  has(key: string): boolean {
    return this.#tags.has(key);
  }

  /**
   * These tags as ECS reports them.
   */
  toOutput(): readonly SimEcsTag[] {
    return this.#tags
      .values()
      .map((tag) => ({ ...tag }))
      .toArray();
  }

  /**
   * These tags as a value by key, which is how IAM reads them.
   */
  toRecord(): Readonly<Record<string, string>> {
    return Object.fromEntries(
      this.#tags.entries().map(([key, tag]) => [key, tag.value ?? ""]),
    );
  }
}
