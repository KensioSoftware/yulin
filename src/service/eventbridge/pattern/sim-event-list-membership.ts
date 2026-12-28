/**
 * Which member of each list around it an event field was read from.
 *
 * Two fields can satisfy one pattern together when they agree on every list
 * they share. A list is identified by the array itself, since one path can
 * lead to several lists when an outer list repeats it.
 */
export class SimEventListMembership {
  static readonly none = new SimEventListMembership(new Map());

  private readonly indexes: ReadonlyMap<readonly unknown[], number>;

  private constructor(indexes: ReadonlyMap<readonly unknown[], number>) {
    this.indexes = indexes;
  }

  /**
   * The membership of something read from one member of a further list.
   */
  inside(list: readonly unknown[], index: number): SimEventListMembership {
    return new SimEventListMembership(
      new Map([...this.indexes, [list, index]]),
    );
  }

  /**
   * Whether the two name the same member of every list they share.
   */
  agreesWith(other: SimEventListMembership): boolean {
    return this.indexes.entries().every(([list, index]) => {
      const otherIndex = other.indexes.get(list);

      return otherIndex === undefined || otherIndex === index;
    });
  }

  /**
   * The members named by either one.
   */
  and(other: SimEventListMembership): SimEventListMembership {
    return new SimEventListMembership(
      new Map([...this.indexes, ...other.indexes]),
    );
  }
}
