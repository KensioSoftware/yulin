import type { JSONValue } from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * Write a request's fields the way an API spelling them in lower case does.
 *
 * Amazon States Language writes every integration's fields with a capital. The
 * ECS and Step Functions APIs start theirs with a lower-case letter.
 */
export function simStatesLowerMembers(value: JSONValue): JSONValue {
  return renamed(value, (name) => name.charAt(0).toLowerCase());
}

/**
 * Write a response's fields the way Amazon States Language does.
 */
export function simStatesUpperMembers(value: JSONValue): JSONValue {
  return renamed(value, (name) => name.charAt(0).toUpperCase());
}

/**
 * Rename every field of a value, however deep it is.
 */
function renamed(value: JSONValue, first: (name: string) => string): JSONValue {
  if (Array.isArray(value)) {
    return value.map((element) => renamed(element, first));
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, held]) => [
      `${first(name)}${name.slice(1)}`,
      renamed(held, first),
    ]),
  );
}
