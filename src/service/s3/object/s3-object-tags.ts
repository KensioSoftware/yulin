import { SimS3InvalidTag } from "../error/sim-s3.error.js";

/**
 * The most tags real S3 holds against one Object.
 */
const simS3MaxObjectTags = 10;

/** The most UTF-16 code units real S3 takes in a tag key. */
const simS3MaxTagKeyLength = 128;

/** The most UTF-16 code units real S3 takes in a tag value. */
const simS3MaxTagValueLength = 256;

/**
 * One tag on an Object, in the form a request states it and a read hands it
 * back.
 */
export interface SimS3ObjectTag {
  readonly Key: string;
  readonly Value: string;
}

/**
 * One tag as it arrives, where a request is free to leave either half out.
 *
 * The SDK types both members optional, so a tag naming no key reaches the
 * simulator and is refused here rather than stored under an empty key.
 */
export interface SimS3ObjectTagInput {
  readonly Key?: string | undefined;
  readonly Value?: string | undefined;
}

/**
 * The tags one simulated S3 Object carries.
 *
 * Held as a map because a tag set is keyed. Real S3 refuses two tags sharing a
 * key, and every question anything asks of a tag set is about the value under
 * one. The insertion order is the order the request stated, and a read hands
 * them back in it.
 *
 * A set is built once and never changed, so the Object holding it cannot have
 * its tags rewritten by whoever was handed them. `PutObjectTagging` replaces
 * the whole set, which is what real S3 does with one.
 *
 * https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-tagging.html
 */
export class SimS3ObjectTagSet {
  private readonly held: ReadonlyMap<string, string>;

  private constructor(held: ReadonlyMap<string, string>) {
    this.held = held;
  }

  /**
   * The tag set an Object nobody has tagged carries.
   */
  static empty(): SimS3ObjectTagSet {
    return new SimS3ObjectTagSet(new Map());
  }

  /**
   * The tag set a request states, refusing one real S3 would not hold.
   *
   * Every refusal is checked before anything is stored. An Object is never
   * left carrying part of a tag set S3 would have rejected whole. The context
   * names the request, since the same tag set can arrive on a write, on a copy
   * or on a tagging request of its own.
   */
  static from(
    tags: readonly SimS3ObjectTagInput[],
    context: string,
  ): SimS3ObjectTagSet {
    if (tags.length > simS3MaxObjectTags) {
      throw new SimS3InvalidTag(
        `The tag set of ${context} holds ${tags.length} tags. An S3 Object ` +
          `holds at most ${simS3MaxObjectTags}.`,
      );
    }

    const held = new Map<string, string>();

    for (const tag of tags) {
      const key = tag.Key;

      if (key === undefined || key.length === 0) {
        throw new SimS3InvalidTag(`A tag of ${context} names no key.`);
      }

      if (held.has(key)) {
        throw new SimS3InvalidTag(
          `The tag set of ${context} states the key ${key} twice. An S3 ` +
            `Object holds one value under each tag key.`,
        );
      }

      const value = tag.Value ?? "";
      requireTagLength(key, value, context);
      held.set(key, value);
    }

    return new SimS3ObjectTagSet(held);
  }

  /** Whether this set holds no tags. */
  get isEmpty(): boolean {
    return this.held.size === 0;
  }

  /**
   * The tags, in the order the request that set them stated.
   */
  get tags(): readonly SimS3ObjectTag[] {
    return this.held
      .entries()
      .map(([Key, Value]) => ({ Key, Value }))
      .toArray();
  }

  /**
   * Whether this Object carries exactly this tag.
   *
   * Both halves have to match, because that is what a lifecycle rule filtering
   * on a tag asks: a rule for `archive=true` says nothing about an Object
   * tagged `archive=false`.
   */
  has(key: string, value: string): boolean {
    return this.held.get(key) === value;
  }
}

/**
 * Refuse a tag longer than real S3 holds.
 */
function requireTagLength(key: string, value: string, context: string): void {
  if (key.length > simS3MaxTagKeyLength) {
    throw new SimS3InvalidTag(
      `A tag key of ${context} is ${key.length} characters long. S3 takes at ` +
        `most ${simS3MaxTagKeyLength}.`,
    );
  }

  if (value.length > simS3MaxTagValueLength) {
    throw new SimS3InvalidTag(
      `The value of the tag ${key} of ${context} is ${value.length} ` +
        `characters long. S3 takes at most ${simS3MaxTagValueLength}.`,
    );
  }
}
