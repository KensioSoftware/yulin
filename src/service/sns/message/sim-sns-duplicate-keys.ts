/**
 * The strings and structural characters of a JSON document.
 */
const tokenPattern = /"(?:[^"\\]|\\.)*"|[{}[\],]/gu;

const depthChanges: ReadonlyMap<string, number> = new Map([
  ["{", 1],
  ["[", 1],
  ["}", -1],
  ["]", -1],
]);

/**
 * Whether a JSON object names one of its own keys twice.
 *
 * `JSON.parse` keeps the last of two equal keys, so the text is read instead.
 * It has to be valid JSON for an object. Keys of a nested object are left
 * alone.
 */
export function simSnsHasDuplicateKeys(objectJson: string): boolean {
  const keys = new Set<unknown>();
  let depth = 0;
  let previous = "";

  for (const [token] of objectJson.matchAll(tokenPattern)) {
    const isKey =
      depth === 1 &&
      token.startsWith('"') &&
      (previous === "{" || previous === ",");

    if (isKey) {
      // Two spellings of one key are the same key once their escapes are read.
      const key: unknown = JSON.parse(token);

      if (keys.has(key)) {
        return true;
      }

      keys.add(key);
    }

    depth += depthChanges.get(token) ?? 0;
    previous = token;
  }

  return false;
}
