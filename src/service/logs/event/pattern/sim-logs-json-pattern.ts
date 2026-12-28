import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import { readSimLogsJsonCondition } from "./sim-logs-json-condition.js";
import { SimLogsJsonSelector } from "./sim-logs-json-selector.js";
import {
  SimLogsPatternReader,
  type SimLogsPatternTest,
} from "./sim-logs-pattern-reader.js";
import type {
  SimLogsCompiledPattern,
  SimLogsPatternMatch,
} from "./sim-logs-structured-pattern.js";

/**
 * How many wildcard selectors one pattern may carry.
 */
const maximumWildcards = 3;

/**
 * A JSON filter pattern, such as `{ $.level = "ERROR" && $.latency > 500 }`.
 *
 * It matches a log event whose whole message is a JSON object. A line with
 * text around the JSON matches nothing, as on real CloudWatch Logs.
 */
export class SimLogsJsonPattern implements SimLogsCompiledPattern {
  readonly regexCount: number;
  readonly #selectors: SimLogsJsonSelector[] = [];
  readonly #test: SimLogsPatternTest<object>;

  constructor(pattern: string) {
    if (!pattern.endsWith("}")) {
      throw simLogsInvalidFilterPattern("a JSON pattern has to end with }");
    }

    const reader = new SimLogsPatternReader(pattern.slice(1, -1));

    this.regexCount = reader.regexCount;
    this.#test = reader.expression(() => this.condition(reader));
    reader.finish();
    this.refuseTooManyWildcards();
  }

  match(message: string): SimLogsPatternMatch | undefined {
    const document = jsonObject(message);

    if (document === undefined || !this.#test(document)) {
      return undefined;
    }

    return {
      extractedValues: this.extractedValues(document),
      read: (reference) =>
        firstText(new SimLogsJsonSelector(reference), document),
    };
  }

  checkReference(reference: string): void {
    // Building one is what refuses a reference that is not a selector.
    new SimLogsJsonSelector(reference);
  }

  /**
   * Read one condition, such as `$.level = "ERROR"` or `$.error IS NULL`.
   */
  private condition(reader: SimLogsPatternReader): SimLogsPatternTest<object> {
    const selector = new SimLogsJsonSelector(
      reader.take("a property selector", "selector").text,
    );

    this.#selectors.push(selector);

    return readSimLogsJsonCondition(selector, reader);
  }

  private extractedValues(document: object): Record<string, string> {
    const extracted: Record<string, string> = {};

    for (const selector of this.#selectors) {
      const text = firstText(selector, document);

      if (text !== undefined) {
        extracted[selector.text] = text;
      }
    }

    return extracted;
  }

  private refuseTooManyWildcards(): void {
    let wildcards = 0;

    for (const selector of this.#selectors) {
      wildcards += selector.wildcardCount;
    }

    if (wildcards > maximumWildcards) {
      throw simLogsInvalidFilterPattern(
        `a pattern may have at most ${maximumWildcards} wildcard selectors`,
      );
    }
  }
}

/**
 * The first string, number or boolean a selector points at, as text.
 */
function firstText(
  selector: SimLogsJsonSelector,
  document: object,
): string | undefined {
  for (const value of selector.values(document)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return String(value);
    }
  }

  return undefined;
}

/**
 * Read a log event message as a JSON object, where it is one.
 */
function jsonObject(message: string): object | undefined {
  try {
    const document: unknown = JSON.parse(message);

    return typeof document === "object" && !Array.isArray(document)
      ? (document ?? undefined)
      : undefined;
  } catch {
    return undefined;
  }
}
