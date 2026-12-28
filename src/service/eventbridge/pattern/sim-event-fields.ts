import { isRecord } from "../../../util/type-guard/record.js";
import { SimEventListMembership } from "./sim-event-list-membership.js";

/**
 * The path of a key inside the object at another path.
 */
export function eventFieldPath(parent: string, key: string): string {
  if (parent === "") {
    return key;
  }

  return `${parent}.${key}`;
}

/**
 * One value an event carries, and the list members it was read from.
 */
interface SimEventFieldValue {
  readonly value: unknown;
  readonly membership: SimEventListMembership;
}

/**
 * The leaf values of one event, by the path of the field holding them.
 *
 * Objects are the way to a value and are not values themselves. A list gives
 * its field one value for each member. An empty list is kept as the value, so
 * that the field still exists.
 */
export class SimEventFields {
  private readonly values = new Map<string, SimEventFieldValue[]>();
  private listCount = 0;

  constructor(event: object) {
    this.readObject(event, "", SimEventListMembership.none);
  }

  /**
   * The values at a path that can be matched alongside a membership.
   */
  at(
    path: string,
    membership: SimEventListMembership,
  ): readonly SimEventFieldValue[] {
    const values = this.values.get(path) ?? [];

    return values.filter((field) => field.membership.agreesWith(membership));
  }

  /**
   * The lists that the values at a path were read from.
   */
  listsAt(path: string): ReadonlySet<number> {
    const values = this.values.get(path) ?? [];

    return new Set(values.flatMap(({ membership }) => [...membership.lists]));
  }

  /**
   * Read every field of an object.
   */
  private readObject(
    object: object,
    parent: string,
    membership: SimEventListMembership,
  ): void {
    for (const [key, value] of Object.entries(object)) {
      this.readValue(value, eventFieldPath(parent, key), membership);
    }
  }

  /**
   * Read whatever a field or a list member holds.
   */
  private readValue(
    value: unknown,
    path: string,
    membership: SimEventListMembership,
  ): void {
    if (isRecord(value)) {
      this.readObject(value, path, membership);
    } else if (Array.isArray(value) && value.length > 0) {
      this.readList(value, path, membership);
    } else {
      const values = this.values.get(path) ?? [];
      values.push({ value: value ?? null, membership });
      this.values.set(path, values);
    }
  }

  /**
   * Read every member of a list.
   *
   * Only an object or a list inside the list is tied to its index. Plain
   * values are free of each other, so two conditions can take different ones.
   */
  private readList(
    list: readonly unknown[],
    path: string,
    membership: SimEventListMembership,
  ): void {
    const listId = this.listCount;
    this.listCount += 1;

    for (const [index, member] of list.entries()) {
      if (isRecord(member) || Array.isArray(member)) {
        this.readValue(member, path, membership.inside(listId, index));
      } else {
        this.readValue(member, path, membership);
      }
    }
  }
}
