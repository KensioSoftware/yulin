/** The named entities AWS WAF decodes, and what each stands for. */
const namedEntities = new Map<string, string>([
  ["quot", '"'],
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["nbsp", "\u{A0}"],
  ["nonbreakingspace", "\u{A0}"],
  ["newline", "\n"],
  ["tab", "\t"],
  ["lcub", "{"],
  ["lbrace", "{"],
  ["verbar", "|"],
  ["vert", "|"],
  ["verticalline", "|"],
  ["rcub", "}"],
  ["rbrace", "}"],
  ["excl", "!"],
  ["num", "#"],
  ["dollar", "$"],
  ["percent", "%"],
  ["percnt", "%"],
  ["apos", "'"],
  ["lpar", "("],
  ["rpar", ")"],
  ["ast", "*"],
  ["midast", "*"],
  ["plus", "+"],
  ["comma", ","],
  ["period", "."],
  ["sol", "/"],
  ["colon", ":"],
  ["semi", ";"],
  ["equals", "="],
  ["quest", "?"],
  ["tilde", "~"],
  ["diacriticaltilde", "~"],
  ["minus", "-"],
  ["lsqb", "["],
  ["lbrack", "["],
  ["bsol", "\\"],
  ["rsqb", "]"],
  ["rbrack", "]"],
  ["hat", "^"],
  ["lowbar", "_"],
  ["underbar", "_"],
  ["grave", "`"],
  ["diacriticalgrave", "`"],
]);

/**
 * Decode the HTML entities WAF's HTML_ENTITY_DECODE decodes, named and
 * numbered alike. Names are matched whatever their case.
 */
export function simWafHtmlEntityDecode(value: string): string {
  return value.replaceAll(
    /&(#x[\da-f]+|#\d+|[a-z]+);?/giu,
    (entity: string, body: string) =>
      decodeEntity(body.toLowerCase()) ?? entity,
  );
}

function decodeEntity(body: string): string | undefined {
  if (body.startsWith("#x")) {
    return fromCodePoint(Number.parseInt(body.slice(2), 16));
  }

  if (body.startsWith("#")) {
    return fromCodePoint(Number(body.slice(1)));
  }

  return namedEntities.get(body);
}

function fromCodePoint(codePoint: number): string | undefined {
  return codePoint <= 0x10_ff_ff ? String.fromCodePoint(codePoint) : undefined;
}
