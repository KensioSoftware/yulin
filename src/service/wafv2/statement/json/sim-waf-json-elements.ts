/**
 * One key or value of a JSON body.
 */
export interface SimWafJsonElement {
  readonly kind: "KEY" | "VALUE";
  readonly text: string;

  /**
   * The JSON Pointer a rule includes the element by. A value has its own path,
   * and a key has the path of the object holding it. A rule including `/a/b`
   * reads the keys inside `b` and leaves `b` itself alone.
   */
  readonly pointer: string;
}

/**
 * What a JSON body held, and whether all of it could be parsed.
 */
export interface SimWafJsonReading {
  readonly elements: readonly SimWafJsonElement[];
  readonly complete: boolean;
}

/**
 * Read the keys and values of a JSON body.
 *
 * Elements read before a parsing failure are kept, because a rule with no
 * fallback behaviour inspects the body up to that point.
 */
export function simWafJsonElements(body: string): SimWafJsonReading {
  const reader = new SimWafJsonReader(body);

  return { complete: reader.read(), elements: reader.elements };
}

/**
 * How deeply a body can nest before it counts as one that will not parse. AWS
 * publishes no figure. This one is out of the way of any real body and well
 * inside what the call stack holds.
 */
const deepestNesting = 500;

/**
 * Reads JSON as leniently as AWS WAF says it does.
 *
 * A missing comma, a missing colon and an extra colon all parse. A duplicate
 * key, a truncated body and a body that is no object or array do not.
 */
class SimWafJsonReader {
  readonly elements: SimWafJsonElement[] = [];

  readonly #body: string;
  #at = 0;

  constructor(body: string) {
    this.#body = body;
  }

  /**
   * Read the whole body, and answer with whether all of it parsed.
   */
  read(): boolean {
    this.take(/\s*/y);

    if (!"{[".includes(this.#body.charAt(this.#at))) {
      return false;
    }

    return this.value("", 0) && this.take(/\s*$/y) !== undefined;
  }

  private value(pointer: string, depth: number): boolean {
    if (depth > deepestNesting) {
      return false;
    }

    if (this.take(/\{/y) !== undefined) {
      return this.members(pointer, depth);
    }

    if (this.take(/\[/y) !== undefined) {
      return this.items(pointer, depth);
    }

    const text =
      this.string() ??
      this.take(/(?:true|false|null|-?\d[\d+.Ee-]*)(?=[\s,:\]}]|$)/y);

    return this.add("VALUE", text, pointer);
  }

  private members(pointer: string, depth: number): boolean {
    const keys = new Set<string>();

    for (;;) {
      this.separators();

      if (this.take(/\}/y) !== undefined) {
        return true;
      }

      const key = this.string();

      if (key === undefined || keys.has(key)) {
        return false;
      }

      keys.add(key);
      this.add("KEY", key, pointer);
      this.separators();

      if (!this.value(`${pointer}/${pointerToken(key)}`, depth + 1)) {
        return false;
      }
    }
  }

  private items(pointer: string, depth: number): boolean {
    for (let index = 0; ; index += 1) {
      this.separators();

      if (this.take(/\]/y) !== undefined) {
        return true;
      }

      if (!this.value(`${pointer}/${index}`, depth + 1)) {
        return false;
      }
    }
  }

  private separators(): void {
    this.take(/[\s,:]*/y);
  }

  private string(): string | undefined {
    const quoted = this.take(/"(?:[^"\\]|\\.)*"/y);

    if (quoted === undefined) {
      return undefined;
    }

    try {
      return JSON.parse(quoted) as string;
    } catch {
      return undefined;
    }
  }

  private add(
    kind: SimWafJsonElement["kind"],
    text: string | undefined,
    pointer: string,
  ): boolean {
    if (text !== undefined) {
      this.elements.push({ kind, text, pointer });
    }

    return text !== undefined;
  }

  /**
   * Take what an expression matches at the current position.
   */
  private take(expression: RegExp): string | undefined {
    expression.lastIndex = this.#at;

    const taken = expression.exec(this.#body)?.[0];

    this.#at += taken?.length ?? 0;

    return taken;
  }
}

/**
 * A key as a JSON Pointer writes it, with its `~` and `/` escaped.
 */
function pointerToken(key: string): string {
  return key.replaceAll("~", "~0").replaceAll("/", "~1");
}
