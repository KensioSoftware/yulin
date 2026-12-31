import {
  SimSesTemplateEach,
  SimSesTemplateIf,
  type SimSesTemplateNode,
  SimSesTemplatePartial,
  SimSesTemplateText,
  SimSesTemplateValue,
  SimSesTemplateWith,
} from "./sim-ses-template-nodes.js";
import { SimSesTemplatePath } from "./sim-ses-template-path.js";
import {
  SimSesTemplateMalformed,
  SimSesTemplateSyntaxUnsupported,
} from "./sim-ses-template-syntax.js";
import {
  simSesTemplateTokens,
  type SimSesTemplateToken,
} from "./sim-ses-template-tokens.js";

const inlineDefinition = /^#\*\s*inline\s+["']([^"']+)["']$/;
const partialCall = /^>\s*([\w$/.-]+)$/;

/**
 * Parses one part of a template into the nodes that render it.
 *
 * The two kinds of refusal both happen here, so a template SES could not
 * render and one this simulator could not are each reported where they are
 * written.
 */
export class SimSesTemplateParser {
  /** The inline partials the part defines, by name. */
  readonly partials = new Map<string, readonly SimSesTemplateNode[]>();

  readonly #tokens: readonly SimSesTemplateToken[];
  readonly #calledPartials = new Set<string>();
  #position = 0;

  constructor(source: string) {
    this.#tokens = simSesTemplateTokens(source);
  }

  /**
   * Parse the whole part.
   */
  parse(): readonly SimSesTemplateNode[] {
    const nodes = this.#nodes();
    const ending = this.#ending();

    if (ending !== undefined) {
      throw new SimSesTemplateMalformed(`{{${ending}}} closes nothing.`);
    }

    for (const name of this.#calledPartials) {
      if (!this.partials.has(name)) {
        throw new SimSesTemplateMalformed(
          `{{> ${name}}} names a partial this part does not define.`,
        );
      }
    }

    return nodes;
  }

  /**
   * Parse up to the tag ending the block being read, or to the end of the part.
   */
  #nodes(): readonly SimSesTemplateNode[] {
    const nodes: SimSesTemplateNode[] = [];

    for (;;) {
      const token = this.#tokens[this.#position];

      if (token === undefined || isEnding(token)) {
        return nodes;
      }

      this.#position += 1;
      nodes.push(
        token.kind === "text"
          ? new SimSesTemplateText(token.text)
          : this.#tag(token.expression),
      );
    }
  }

  /**
   * Take the tag that ended a block, or undefined at the end of the part.
   */
  #ending(): string | undefined {
    const token = this.#tokens[this.#position];

    this.#position += 1;

    return token?.kind === "tag" ? token.expression : undefined;
  }

  #tag(expression: string): SimSesTemplateNode {
    if (expression.startsWith("#*")) {
      return this.#inlinePartial(expression);
    }

    if (expression.startsWith("#")) {
      const block = expression.slice(1).trim();
      const [helper = ""] = block.split(/\s+/, 1);

      return this.#block(block, `/${helper}`);
    }

    if (expression.startsWith(">")) {
      const name = partialCall.exec(expression)?.[1];

      if (name === undefined) {
        throw new SimSesTemplateSyntaxUnsupported(expression);
      }

      this.#calledPartials.add(name);

      return new SimSesTemplatePartial(name);
    }

    return new SimSesTemplateValue(new SimSesTemplatePath(expression));
  }

  #inlinePartial(expression: string): SimSesTemplateNode {
    const name = inlineDefinition.exec(expression)?.[1];

    if (name === undefined) {
      throw new SimSesTemplateSyntaxUnsupported(expression);
    }

    this.partials.set(name, this.#nodes());
    requireClosing(this.#ending(), "/inline");

    return new SimSesTemplateText("");
  }

  /**
   * Parse a block from just inside its opening tag through to its closing one.
   *
   * `{{else if}}` opens a second block inside the first with one closing tag
   * between them, so the inner one is parsed against the outer one's.
   */
  #block(expression: string, closing: string): SimSesTemplateNode {
    const [helper, argument = "", ...rest] = expression.split(/\s+/);

    if (argument === "" || rest.length > 0) {
      throw new SimSesTemplateSyntaxUnsupported(`#${expression}`);
    }

    const path = new SimSesTemplatePath(argument);
    const body = this.#nodes();
    const otherwise = this.#otherwise(closing);

    if (helper === "if") {
      return new SimSesTemplateIf({ path, body, otherwise });
    }

    if (helper === "unless") {
      return new SimSesTemplateIf({ path, body: otherwise, otherwise: body });
    }

    if (helper === "each") {
      return new SimSesTemplateEach({ path, body, otherwise });
    }

    if (helper === "with") {
      return new SimSesTemplateWith({ path, body, otherwise });
    }

    throw new SimSesTemplateSyntaxUnsupported(`#${expression}`);
  }

  #otherwise(closing: string): readonly SimSesTemplateNode[] {
    const ending = this.#ending();

    if (ending === "else" || ending === "^") {
      const nodes = this.#nodes();

      requireClosing(this.#ending(), closing);

      return nodes;
    }

    if (ending?.startsWith("else") === true) {
      return [this.#block(ending.slice("else".length).trim(), closing)];
    }

    requireClosing(ending, closing);

    return [];
  }
}

function isEnding(token: SimSesTemplateToken): boolean {
  return (
    token.kind === "tag" && /^(?:\/|\^$|else(?:\s|$))/.test(token.expression)
  );
}

function requireClosing(ending: string | undefined, closing: string): void {
  if (ending === closing) {
    return;
  }

  const found = ending === undefined ? "the end of the part" : `{{${ending}}}`;

  throw new SimSesTemplateMalformed(
    `{{${closing}}} was expected before ${found}.`,
  );
}
