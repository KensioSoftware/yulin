/**
 * One piece of a template, being either literal text or the inside of a
 * `{{ }}` tag with its braces and whitespace control taken off.
 */
export type SimSesTemplateToken =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "tag"; readonly expression: string };

/**
 * How much of the text beside a tag the tag takes away with it. A `~` takes
 * all the whitespace. A block tag alone on its line takes the rest of the line.
 */
type SimSesTemplateStrip = "nothing" | "line" | "whitespace";

/**
 * A comment that may hold `}}`, an unescaped `{{{ }}}` value, or any other tag.
 */
const tagPattern =
  /\{\{~?!--[\s\S]*?--~?\}\}|\{\{~?\{[\s\S]*?\}~?\}\}|\{\{[\s\S]*?\}\}/g;

const openingBraces = /^\{\{~?[{&]?/;
const closingBraces = /\}?~?\}\}$/;
const inlineDefinition = /^[ \t]*\{\{~?#\*/;

/**
 * Split a template into its text and tags, dropping comments and applying
 * Handlebars whitespace control.
 */
export function simSesTemplateTokens(
  source: string,
): readonly SimSesTemplateToken[] {
  const tokens: SimSesTemplateToken[] = [];
  let position = 0;
  let strip: SimSesTemplateStrip = "nothing";

  for (const match of source.matchAll(tagPattern)) {
    const tag = new SimSesTemplateTag(source, match.index, match[0]);
    const text = stripStart(source.slice(position, tag.start), strip);

    tokens.push({ kind: "text", text: stripEnd(text, tag.stripBefore) });

    if (!tag.expression.startsWith("!")) {
      tokens.push({ kind: "tag", expression: tag.expression });
    }

    position = tag.end;
    strip = tag.stripAfter;
  }

  tokens.push({
    kind: "text",
    text: stripStart(source.slice(position), strip),
  });

  return tokens;
}

/**
 * One tag where it stands in the template.
 */
class SimSesTemplateTag {
  readonly start: number;
  readonly end: number;
  readonly expression: string;
  readonly #source: string;
  readonly #written: string;

  constructor(source: string, start: number, written: string) {
    this.start = start;
    this.end = start + written.length;
    this.expression = written
      .replace(openingBraces, "")
      .replace(closingBraces, "")
      .trim();
    this.#source = source;
    this.#written = written;
  }

  get stripBefore(): SimSesTemplateStrip {
    if (this.#written.startsWith("{{~")) {
      return "whitespace";
    }

    // The indentation before a partial stays, because Handlebars indents what
    // the partial renders by it.
    return this.#isAloneOnItsLine && !this.expression.startsWith(">")
      ? "line"
      : "nothing";
  }

  get stripAfter(): SimSesTemplateStrip {
    if (this.#written.endsWith("~}}")) {
      return "whitespace";
    }

    return this.#isAloneOnItsLine ? "line" : "nothing";
  }

  /**
   * Whether this is a tag that renders no value of its own and has its line to
   * itself. A whole inline partial written on one line counts, as SES
   * documents that the newline after one is left out.
   */
  get #isAloneOnItsLine(): boolean {
    if (!/^(?:[#/!>^]|else\b)/.test(this.expression)) {
      return false;
    }

    const lineStart = this.#source.lastIndexOf("\n", this.start - 1) + 1;
    const before = this.#source.slice(
      this.start === 0 ? 0 : lineStart,
      this.start,
    );
    const [after = ""] = this.#source.slice(this.end).split("\n", 1);

    return (
      after.trim() === "" &&
      (before.trim() === "" ||
        (this.expression === "/inline" && inlineDefinition.test(before)))
    );
  }
}

function stripStart(text: string, strip: SimSesTemplateStrip): string {
  if (strip === "whitespace") {
    return text.trimStart();
  }

  return strip === "line" ? text.replace(/^[ \t]*\r?\n?/, "") : text;
}

function stripEnd(text: string, strip: SimSesTemplateStrip): string {
  if (strip === "whitespace") {
    return text.trimEnd();
  }

  return strip === "line" ? text.replace(/[ \t]*$/, "") : text;
}
