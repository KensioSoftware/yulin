/**
 * Which member of each list around it an event field was read from.
 *
 * Two fields can satisfy one pattern together when they agree on every list
 * they share. A list is identified by a number the event's fields give it,
 * since one path can lead to several lists when an outer list repeats it.
 */
export class SimEventListMembership {
  static readonly none = new SimEventListMembership(new Map());

  private readonly indexes: ReadonlyMap<number, number>;

  private constructor(indexes: ReadonlyMap<number, number>) {
    this.indexes = indexes;
  }

  /**
   * The lists a member is named for.
   */
  get lists(): Iterable<number> {
    return this.indexes.keys();
  }

  /**
   * Text that two memberships share when they name the same members.
   */
  get key(): string {
    return [...this.indexes]
      .toSorted(([left], [right]) => left - right)
      .map(([list, index]) => `${list}:${index}`)
      .join(",");
  }

  /**
   * The membership of something read from one member of a further list.
   */
  inside(list: number, index: number): SimEventListMembership {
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

  /**
   * The members named for some of the lists, leaving the others out.
   */
  within(lists: ReadonlySet<number>): SimEventListMembership {
    return new SimEventListMembership(
      new Map(this.indexes.entries().filter(([list]) => lists.has(list))),
    );
  }
}
