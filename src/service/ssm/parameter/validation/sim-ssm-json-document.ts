import { isRecord } from "../../../../util/type-guard/record.js";

const maxDepth = 64;

/**
 * A string, or a comment where comments are allowed.
 *
 * Matching strings first keeps a `//` inside one from reading as a comment.
 */
const stringOrComment = /"(?:[^"\\]|\\.)*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\//gv;

const token = /"(?:[^"\\]|\\.)*"|[\{\}\[\]:]/gv;

/**
 * Whether a value is what the `json` data type accepts.
 *
 * The top level is an object or an array. No object repeats a key, and
 * nothing nests more than 64 levels deep.
 */
export function isSimSsmJsonDocument(value: string): boolean {
  return (
    isObjectOrArray(value) && nestsWithinLimit(value) && !repeatsKey(value)
  );
}

/**
 * Whether a value is what the `jsonc` data type accepts, which is `json` with
 * line and block comments.
 */
export function isSimSsmJsoncDocument(value: string): boolean {
  return isSimSsmJsonDocument(
    value.replaceAll(stringOrComment, (matched) =>
      matched.startsWith('"') ? matched : " ",
    ),
  );
}

function isObjectOrArray(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value);

    return Array.isArray(parsed) || isRecord(parsed);
  } catch {
    return false;
  }
}

function nestsWithinLimit(value: string): boolean {
  let depth = 0;
  let deepest = 0;

  for (const [symbol] of value.matchAll(token)) {
    depth += depthChange(symbol);
    deepest = Math.max(deepest, depth);
  }

  return deepest <= maxDepth;
}

function depthChange(symbol: string): number {
  if (symbol === "{" || symbol === "[") {
    return 1;
  }

  return symbol === "}" || symbol === "]" ? -1 : 0;
}

/**
 * Whether any object in a document names one key twice.
 *
 * A string followed by a colon is a key of the innermost open object.
 */
function repeatsKey(value: string): boolean {
  const open: Set<string>[] = [];
  let latest = "";

  for (const [symbol] of value.matchAll(token)) {
    const change = depthChange(symbol);

    if (change === 1) {
      open.push(new Set());
    }

    if (change === -1) {
      open.pop();
    }

    if (symbol === ":" && !addsKey(open.at(-1), latest)) {
      return true;
    }

    latest = symbol;
  }

  return false;
}

/**
 * Add a key to the object it is in, reporting whether it was new there.
 *
 * The key is unescaped first. Two spellings of one key are a repeat.
 */
function addsKey(keys: Set<string> | undefined, quoted: string): boolean {
  const key = String(JSON.parse(quoted));
  const isNew = keys?.has(key) !== true;

  keys?.add(key);

  return isNew;
}
