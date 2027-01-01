import {
  SimSesTemplateEach,
  SimSesTemplateIf,
  SimSesTemplateLiteral,
  type SimSesTemplateArgument,
  type SimSesTemplateNode,
  SimSesTemplatePartial,
  SimSesTemplateProgram,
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
const numberLiteral = /^-?[\d.]+$/;
const namedLiterals: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ["true", true],
  ["false", false],
  ["null", null],
  ["undefined", undefined],
]);
const partialCall = /^>\s*([\w$/.-]+)$/;

/**
 * Parses one part of a template into the nodes that render it.
 *
 * The two kinds of refusal both happen here, so a template SES could not
 * render and one this simulator could not are each reported where they are
 * written.
 */
export class SimSesTemplateParser {
  readonly #tokens: readonly SimSesTemplateToken[];
  readonly #calledPartials = new Set<string>();
  readonly #definedPartials = new Set<string>();
  #position = 0;

  constructor(source: string) {
    this.#tokens = simSesTemplateTokens(source);
  }

  /**
   * Parse the whole part.
   */
  parse(): SimSesTemplateProgram {
    const program = this.#program();
    const ending = this.#ending();

    if (ending !== undefined) {
      throw new SimSesTemplateMalformed(`{{${ending}}} closes nothing.`);
    }

    for (const name of this.#calledPartials) {
      if (!this.#definedPartials.has(name)) {
        throw new SimSesTemplateMalformed(
          `{{> ${name}}} names a partial this part does not define.`,
        );
      }
    }

    return program;
  }

  /**
   * Parse up to the tag ending the block being read, or to the end of the part.
   */
  #program(): SimSesTemplateProgram {
    const nodes: SimSesTemplateNode[] = [];
    const partials = new Map<string, SimSesTemplateProgram>();

    for (;;) {
      const token = this.#tokens[this.#position];

      if (token === undefined || isEnding(token)) {
        return new SimSesTemplateProgram(nodes, partials);
      }

      this.#position += 1;

      if (token.kind === "text") {
        nodes.push(new SimSesTemplateText(token.text));
      } else if (token.expression.startsWith("#*")) {
        partials.set(...this.#inlinePartial(token.expression));
      } else {
        nodes.push(this.#tag(token.expression, token.indent));
      }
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

  #tag(expression: string, indent: string): SimSesTemplateNode {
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

      return new SimSesTemplatePartial(name, indent);
    }

    return new SimSesTemplateValue(new SimSesTemplatePath(expression));
  }

  #inlinePartial(
    expression: string,
  ): readonly [name: string, partial: SimSesTemplateProgram] {
    const name = inlineDefinition.exec(expression)?.[1];

    if (name === undefined) {
      throw new SimSesTemplateSyntaxUnsupported(expression);
    }

    const partial = this.#program();

    requireClosing(this.#ending(), "/inline");
    this.#definedPartials.add(name);

    return [name, partial];
  }

  /**
   * Parse a block from just inside its opening tag through to its closing one.
   *
   * `{{else if}}` opens a second block inside the first with one closing tag
   * between them, so the inner one is parsed against the outer one's.
   */
  #block(expression: string, closing: string): SimSesTemplateNode {
    const [helper, written = "", ...rest] = expression.split(/\s+/);

    if (written === "" || rest.length > 0) {
      throw new SimSesTemplateSyntaxUnsupported(`#${expression}`);
    }

    const argument = blockArgument(written);
    const body = this.#program();
    const otherwise = this.#otherwise(closing);

    if (helper === "if") {
      return new SimSesTemplateIf({ argument, body, otherwise });
    }

    if (helper === "unless") {
      return new SimSesTemplateIf({
        argument,
        body: otherwise,
        otherwise: body,
      });
    }

    if (helper === "each") {
      return new SimSesTemplateEach({ argument, body, otherwise });
    }

    if (helper === "with") {
      return new SimSesTemplateWith({ argument, body, otherwise });
    }

    throw new SimSesTemplateSyntaxUnsupported(`#${expression}`);
  }

  #otherwise(closing: string): SimSesTemplateProgram {
    const ending = this.#ending();

    if (ending === "else" || ending === "^") {
      const program = this.#program();

      requireClosing(this.#ending(), closing);

      return program;
    }

    if (ending?.startsWith("else") === true) {
      return new SimSesTemplateProgram([
        this.#block(ending.slice("else".length).trim(), closing),
      ]);
    }

    requireClosing(ending, closing);

    return new SimSesTemplateProgram([]);
  }
}

/**
 * What a block is given, which is a value written out or a path to one.
 */
function blockArgument(written: string): SimSesTemplateArgument {
  if (namedLiterals.has(written)) {
    return new SimSesTemplateLiteral(namedLiterals.get(written));
  }

  return numberLiteral.test(written) && Number.isFinite(Number(written))
    ? new SimSesTemplateLiteral(Number(written))
    : new SimSesTemplatePath(written);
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
