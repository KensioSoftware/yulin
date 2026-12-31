import { SimSesUnsupportedOperationException } from "../../error/sim-ses.error.js";
import { SimSesTemplateRenderingError } from "./sim-ses-template-rendering-error.js";
import type { SimSesTemplatePath } from "./sim-ses-template-path.js";
import type { SimSesTemplateScope } from "./sim-ses-template-scope.js";

/** What template data can hold that a condition reads as false. */
const falsyValues: ReadonlySet<unknown> = new Set([
  undefined,
  null,
  false,
  0,
  "",
]);

/** How deep partials may call each other before the render is given up on. */
const maximumPartialDepth = 100;

/**
 * One parsed piece of a template.
 */
export interface SimSesTemplateNode {
  render(scope: SimSesTemplateScope, partialDepth: number): string;
}

/**
 * What a block reads its condition, its list or its new context from.
 */
export interface SimSesTemplateArgument {
  read(scope: SimSesTemplateScope): unknown;
}

/**
 * A run of nodes and the inline partials defined among them.
 *
 * A partial can be called from anywhere in the run that defines it, and from
 * the blocks inside. Outside, a partial of the same name keeps its own meaning.
 */
export class SimSesTemplateProgram implements SimSesTemplateNode {
  readonly #nodes: readonly SimSesTemplateNode[];
  readonly #partials: ReadonlyMap<string, SimSesTemplateProgram>;

  constructor(
    nodes: readonly SimSesTemplateNode[],
    partials: ReadonlyMap<string, SimSesTemplateProgram> = new Map(),
  ) {
    this.#nodes = nodes;
    this.#partials = partials;
  }

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const inside = scope.defining(this.#partials);

    return this.#nodes
      .map((node) => node.render(inside, partialDepth))
      .join("");
  }
}

/**
 * `true`, `false`, `null`, `undefined` or a number, written as an argument.
 */
export class SimSesTemplateLiteral implements SimSesTemplateArgument {
  constructor(private readonly value: unknown) {}

  read(): unknown {
    return this.value;
  }
}

/**
 * Text that goes into the message as written.
 */
export class SimSesTemplateText implements SimSesTemplateNode {
  constructor(private readonly text: string) {}

  render(): string {
    return this.text;
  }
}

/**
 * `{{ path }}`, replaced by the value it names.
 *
 * The value goes in as it stands, in the HTML part as well as the text one.
 * SES documents that it leaves HTML in template data unescaped.
 */
export class SimSesTemplateValue implements SimSesTemplateNode {
  constructor(private readonly path: SimSesTemplatePath) {}

  render(scope: SimSesTemplateScope): string {
    const value = this.path.read(scope);
    const { expression } = this.path;

    if (value === undefined) {
      throw new SimSesTemplateRenderingError(
        `Attribute '${expression}' is not present in the rendering data.`,
      );
    }

    if (value === null) {
      return "";
    }

    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return String(value);
    }

    // Handlebars would put `[object Object]` in the message. Nobody means to
    // send that, and naming the placeholder says where the mistake is.
    throw new SimSesUnsupportedOperationException(
      `Template data for {{${expression}}} is not a value that can go into ` +
        `a message. Substitution renders strings, numbers and booleans.`,
    );
  }
}

interface SimSesTemplateBlockProperties {
  readonly argument: SimSesTemplateArgument;
  readonly body: SimSesTemplateProgram;

  /** What `{{else}}` introduces, empty where the block has none. */
  readonly otherwise: SimSesTemplateProgram;
}

/**
 * `{{#if path}}`.
 */
export class SimSesTemplateIf implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { argument, body, otherwise } = this.block;
    const program = isFalsy(argument.read(scope)) ? otherwise : body;

    return program.render(scope, partialDepth);
  }
}

/**
 * `{{#with path}}`, whose body reads from the value the path names.
 *
 * Zero is a value here, where an `if` reads it as false.
 */
export class SimSesTemplateWith implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { argument, body, otherwise } = this.block;
    const value = argument.read(scope);

    return value !== 0 && isFalsy(value)
      ? otherwise.render(scope, partialDepth)
      : body.render(scope.within(value), partialDepth);
  }
}

/**
 * `{{#each path}}`, rendering its body once for each item of an array or each
 * value of an object.
 */
export class SimSesTemplateEach implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { argument, body, otherwise } = this.block;
    const items = keyedItems(argument.read(scope));

    if (items.length === 0) {
      return otherwise.render(scope, partialDepth);
    }

    return items
      .map(([key, item], index) => {
        const variables = {
          key,
          index,
          first: index === 0,
          last: index === items.length - 1,
        };

        return body.render(scope.iterating(item, variables), partialDepth);
      })
      .join("");
  }
}

/**
 * `{{> name}}`, replaced by the inline partial of that name.
 *
 * A call with a line to itself indents every line of the partial as far as the
 * call is indented.
 */
export class SimSesTemplatePartial implements SimSesTemplateNode {
  constructor(
    private readonly name: string,
    private readonly indent: string,
  ) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    if (partialDepth === maximumPartialDepth) {
      throw new SimSesTemplateRenderingError(
        `Partial '${this.name}' calls itself without end.`,
      );
    }

    const partial = scope.partials.get(this.name);

    if (partial === undefined) {
      throw new SimSesTemplateRenderingError(
        `The partial ${this.name} could not be found.`,
      );
    }

    return partial
      .render(scope, partialDepth + 1)
      .replaceAll(/^(?=[\s\S])/gm, () => this.indent);
  }
}

/**
 * What an `each` goes through. An array is keyed by number and an object by
 * name, and anything else has nothing in it.
 */
function keyedItems(
  value: unknown,
): readonly (readonly [number | string, unknown])[] {
  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => [index, item] as const);
  }

  return typeof value === "object" && value !== null
    ? Object.entries(value)
    : [];
}

/**
 * What Handlebars counts as false, including an empty list.
 */
function isFalsy(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length === 0;
  }

  return falsyValues.has(value);
}
