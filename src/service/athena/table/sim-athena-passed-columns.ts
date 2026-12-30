import type { SimAthenaQueryBlocks } from "./sim-athena-query-blocks.js";
import {
  simAthenaNames,
  type SimAthenaQualifier,
} from "./sim-athena-read-alias.js";
import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";

/**
 * The words that make a row depend on other rows of the same query.
 *
 * A window function numbers or totals a row against its neighbours, and a
 * limit counts them. Leaving a partition out changes the rows that remain.
 */
const rowCounters = new Set(["fetch", "limit", "offset", "over", "window"]);

type SimAthenaSelectItem = readonly SimAthenaSqlToken[];

/**
 * Whether a subquery answers with a read's own column under the column's own
 * name.
 *
 * A filter around the subquery then says as much about the read as one inside
 * it. That takes a select item that is the bare column (`day`, `t.day` or
 * `day AS day`), `*` or `t.*`. Any other item called `day`, such as
 * `min(day) AS day`, is worked out from rows the filter would leave out.
 *
 * A `UNION` takes its column names from its first `SELECT`. A later one passes
 * the column where its item sits in the place the first one names.
 */
export function simAthenaPassesColumn(
  tokens: readonly SimAthenaSqlToken[],
  blocks: SimAthenaQueryBlocks,
  block: number,
  column: string,
  read: SimAthenaQualifier | undefined,
): boolean {
  const beside = blocks.besideOf.get(block) ?? [block];
  const owned = beside.map((each) =>
    tokens.filter((_, position) => blocks.blockOf.at(position) === each),
  );

  if (owned.flat().some((token) => isWord(token, rowCounters))) {
    return false;
  }

  const items = selectItems(owned.at(beside.indexOf(block)) ?? []);
  const place = items.findIndex((item) => isColumn(item, column, read));
  const naming = selectItems(owned.at(0) ?? []);

  return (
    place !== -1 &&
    (block === beside.at(0) ||
      (items.length === naming.length &&
        (items.length === 1 || !items.some(isStar)) &&
        isCalled(naming.at(place) ?? [], column)))
  );
}

/** The items of one `SELECT`, each as the tokens between two commas. */
function selectItems(
  owned: readonly SimAthenaSqlToken[],
): readonly SimAthenaSelectItem[] {
  const items: SimAthenaSqlToken[][] = [[]];
  let depth = 0;

  for (const token of owned.slice(1)) {
    if (depth === 0 && isWord(token, new Set(["from"]))) {
      break;
    }

    if (token.kind === "symbol" && token.text === "(") {
      depth += 1;
    } else if (token.kind === "symbol" && token.text === ")") {
      depth -= 1;
    }

    if (depth === 0 && token.kind === "symbol" && token.text === ",") {
      items.push([]);
    } else if (!isWord(token, new Set(["all", "distinct"]))) {
      items.at(-1)?.push(token);
    }
  }

  return items;
}

/** Whether an item is this read's column, or a `*` holding it. */
function isColumn(
  item: SimAthenaSelectItem,
  column: string,
  read: SimAthenaQualifier | undefined,
): boolean {
  let position = 0;

  while (item[position + 1]?.text === ".") {
    position += 2;
  }

  const rest = item.slice(position + 1);
  const alias = rest[0]?.text === "as" ? rest.slice(1) : rest;
  const kept =
    alias.length === 0 || (alias.length === 1 && isCalled(alias, column));

  return (
    kept &&
    isCalled(item.slice(0, position + 1), column) &&
    simAthenaNames(item, position, read)
  );
}

/** Whether an item answers under this name, or is a `*`. */
function isCalled(item: SimAthenaSelectItem, column: string): boolean {
  const last = item.at(-1);

  return (
    isStar(item) ||
    ((last?.kind === "word" || last?.kind === "quoted") &&
      last.text.toLowerCase() === column)
  );
}

function isStar(item: SimAthenaSelectItem): boolean {
  const last = item.at(-1);

  return last?.kind === "symbol" && last.text === "*";
}

function isWord(token: SimAthenaSqlToken, words: ReadonlySet<string>): boolean {
  return token.kind === "word" && words.has(token.text);
}
