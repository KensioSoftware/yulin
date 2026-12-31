import type { SimSesTemplateScope } from "./sim-ses-template-scope.js";
import { SimSesTemplateSyntaxUnsupported } from "./sim-ses-template-syntax.js";

const pathSegment = /^[\w$-]+$/;
const parentPrefix = "../";

/**
 * A path into the template data, such as `order.id`, `this`, `../name` or
 * `@index`.
 */
export class SimSesTemplatePath {
  /** The path as the template wrote it. */
  readonly expression: string;

  readonly #levelsUp: number;
  readonly #isVariable: boolean;
  readonly #segments: readonly string[];

  constructor(expression: string) {
    let path = expression;
    let levelsUp = 0;

    while (path.startsWith(parentPrefix)) {
      path = path.slice(parentPrefix.length);
      levelsUp += 1;
    }

    if (path === "..") {
      path = "this";
      levelsUp += 1;
    }

    this.expression = expression;
    this.#levelsUp = levelsUp;
    this.#isVariable = path.startsWith("@");
    this.#segments = pathSegments(path.replace(/^(?:@|\.\/)/, ""));

    // Checked a segment at a time. A pattern for a repeated group of repeated
    // characters backtracks badly on a long near miss.
    if (this.#segments.some((segment) => !pathSegment.test(segment))) {
      throw new SimSesTemplateSyntaxUnsupported(expression);
    }
  }

  /**
   * Read what this path names, or undefined where the data lacks it.
   *
   * A name an `each` item lacks is absent even where the data around the item
   * has one. `../` is how a template asks for that.
   */
  read(scope: SimSesTemplateScope): unknown {
    let from: SimSesTemplateScope | undefined = scope;

    for (let level = 0; level < this.#levelsUp; level += 1) {
      from = from?.parent;
    }

    let value: unknown = this.#isVariable ? from?.variables : from?.value;

    for (const segment of this.#segments) {
      value = ownProperty(value, segment);
    }

    return value;
  }
}

/**
 * The names a path walks through, with a leading `this` dropped because every
 * path starts there.
 */
function pathSegments(path: string): readonly string[] {
  if (path === "." || path === "this") {
    return [];
  }

  return path.replace(/^this\./, "").split(".");
}

/**
 * Own properties only, so `{{constructor}}` finds nothing instead of reaching
 * up the prototype chain.
 */
function ownProperty(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  return Object.getOwnPropertyDescriptor(value, name)?.value;
}
