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
 * Render a run of nodes one after another.
 */
export function renderSimSesTemplateNodes(
  nodes: readonly SimSesTemplateNode[],
  scope: SimSesTemplateScope,
  partialDepth: number,
): string {
  return nodes.map((node) => node.render(scope, partialDepth)).join("");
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
  readonly path: SimSesTemplatePath;
  readonly body: readonly SimSesTemplateNode[];

  /** What `{{else}}` introduces, empty where the block has none. */
  readonly otherwise: readonly SimSesTemplateNode[];
}

/**
 * `{{#if path}}`.
 */
export class SimSesTemplateIf implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { path, body, otherwise } = this.block;
    const nodes = isFalsy(path.read(scope)) ? otherwise : body;

    return renderSimSesTemplateNodes(nodes, scope, partialDepth);
  }
}

/**
 * `{{#with path}}`, whose body reads from the value the path names.
 */
export class SimSesTemplateWith implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { path, body, otherwise } = this.block;
    const value = path.read(scope);

    return isFalsy(value)
      ? renderSimSesTemplateNodes(otherwise, scope, partialDepth)
      : renderSimSesTemplateNodes(body, scope.child(value), partialDepth);
  }
}

/**
 * `{{#each path}}`, rendering its body once for each item of an array or each
 * value of an object.
 */
export class SimSesTemplateEach implements SimSesTemplateNode {
  constructor(private readonly block: SimSesTemplateBlockProperties) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    const { path, body, otherwise } = this.block;
    const value = path.read(scope);
    const items =
      typeof value === "object" && value !== null ? Object.entries(value) : [];

    if (items.length === 0) {
      return renderSimSesTemplateNodes(otherwise, scope, partialDepth);
    }

    return items
      .map(([key, item], index) => {
        const variables = {
          key,
          index,
          first: index === 0,
          last: index === items.length - 1,
        };

        return renderSimSesTemplateNodes(
          body,
          scope.child(item, variables),
          partialDepth,
        );
      })
      .join("");
  }
}

/**
 * `{{> name}}`, replaced by the inline partial of that name.
 */
export class SimSesTemplatePartial implements SimSesTemplateNode {
  constructor(private readonly name: string) {}

  render(scope: SimSesTemplateScope, partialDepth: number): string {
    if (partialDepth === maximumPartialDepth) {
      throw new SimSesTemplateRenderingError(
        `Partial '${this.name}' calls itself without end.`,
      );
    }

    return renderSimSesTemplateNodes(
      scope.partials.get(this.name) ?? [],
      scope,
      partialDepth + 1,
    );
  }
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
