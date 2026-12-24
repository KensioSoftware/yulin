import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * The longest path a target takes, in characters.
 */
export const simEventMaximumPathLength = 256;

/**
 * One step of a path: a field by dot or in quoted brackets, an array index, or
 * a wildcard.
 */
const step =
  /\.(?<field>[\w/-]+)|\['(?<quoted>[^']+)'\]|\[(?<index>\d+)\]|\.\*|\[\*\]/uy;

/**
 * What one node of an event holds under a name or an index.
 */
function childrenOf(node: unknown, key: string | undefined): unknown[] {
  if (!isRecord(node) && !Array.isArray(node)) {
    return [];
  }

  const children = new Map<string, unknown>(Object.entries(node));

  if (key === undefined) {
    return children.values().toArray();
  }

  return children.has(key) ? [children.get(key)] : [];
}

/**
 * Whether a path is one EventBridge evaluates at delivery.
 *
 * `MessageGroupId` takes either a path or a value of its own.
 */
export function isSimEventJsonPath(value: string): boolean {
  return value.startsWith("$.");
}

/**
 * The value a JSON path finds in an event, or `undefined` where it finds none.
 *
 * EventBridge evaluates a path when it delivers, and a rule with a mistyped
 * path is stored without complaint. A path in syntax it does not support finds
 * nothing. A path with a wildcard finds the list of everything it matched.
 */
export function simEventJsonPathValue(
  document: unknown,
  path: string,
): unknown {
  if (!path.startsWith("$")) {
    return undefined;
  }

  let found: unknown[] = [document];
  let hasWildcard = false;
  let at = 1;

  while (at < path.length) {
    step.lastIndex = at;

    const read = step.exec(path);

    if (read === null) {
      return undefined;
    }

    const { field, quoted, index } = read.groups ?? {};
    const key = field ?? quoted ?? index;

    hasWildcard ||= key === undefined;
    found = found.flatMap((node) => childrenOf(node, key));
    at = step.lastIndex;
  }

  return hasWildcard && found.length > 0 ? found : found[0];
}
