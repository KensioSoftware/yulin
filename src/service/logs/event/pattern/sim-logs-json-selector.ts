import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";

/**
 * One step of a selector, which is a property name, an array index or `*`.
 */
interface SelectorStep {
  readonly key: string;
  readonly isWildcard: boolean;
}

// oxlint-disable-next-line security/detect-unsafe-regex -- each step opens with a character of its own, so there is one way to match.
const wholeSelector = /^\$(?:\.[\w-]+|\.\*|\.?\['[^']+'\]|\[(?:\d+|\*)\])+$/;
const selectorSteps = /\['([^']+)'\]|\[(\d+|\*)\]|\.([\w-]+|\*)/g;

/**
 * How many wildcards one selector may carry.
 */
const maximumWildcards = 1;

/**
 * A JSON property selector, such as `$.user.id` or `$.items[*].price`.
 */
export class SimLogsJsonSelector {
  readonly text: string;
  readonly #steps: readonly SelectorStep[];

  constructor(text: string) {
    if (!wholeSelector.test(text)) {
      throw simLogsInvalidFilterPattern(
        `${text} is not a JSON property selector, such as $.level`,
      );
    }

    this.text = text;
    this.#steps = text
      .matchAll(selectorSteps)
      .map((step) => selectorStep(step))
      .toArray();

    if (this.wildcardCount > maximumWildcards) {
      throw simLogsInvalidFilterPattern(
        `${text} has more than ${maximumWildcards} wildcard`,
      );
    }
  }

  /**
   * How many wildcards this selector carries.
   */
  get wildcardCount(): number {
    return this.#steps.filter((step) => step.isWildcard).length;
  }

  /**
   * Every value of a document this selector points at.
   *
   * There is at most one without a wildcard.
   */
  values(document: unknown): readonly unknown[] {
    let selected: readonly unknown[] = [document];

    for (const step of this.#steps) {
      selected = selected.flatMap((value) => stepInto(value, step));
    }

    return selected;
  }
}

function selectorStep(step: RegExpMatchArray): SelectorStep {
  const [, quoted, element, name] = step;
  const key = quoted ?? element ?? String(name);

  return { key, isWildcard: quoted === undefined && key === "*" };
}

/**
 * The values one step of a selector reaches from a value.
 */
function stepInto(value: unknown, step: SelectorStep): readonly unknown[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  if (step.isWildcard) {
    return Object.values(value);
  }

  return Object.entries(value)
    .filter(([key]) => key === step.key)
    .map(([, held]) => held as unknown);
}
