/**
 * What a template is read as: an escaped character, a quote, or a variable.
 */
const templatePiece = /\\[\s\S]|"|<(?<name>[^<>"]+)>/gu;

/**
 * Write one variable where the template has it inside a quoted string.
 *
 * EventBridge escapes nothing here. A string goes in as it is, and an object or
 * a list goes in as JSON with its quotes taken out.
 */
function quotedText(value: unknown): string {
  return typeof value === "string"
    ? value
    : JSON.stringify(value).replaceAll('"', "");
}

/**
 * Fill in an `InputTemplate`.
 *
 * A variable outside a quoted string is written as JSON, which puts quotes
 * around a string. A variable whose path found nothing leaves nothing behind,
 * and `{"id": <id>}` is then no longer JSON. A name that is not a variable
 * stays in the text as it was written.
 */
export function filledSimEventInputTemplate(
  template: string,
  variables: ReadonlyMap<string, unknown>,
): string {
  let isQuoted = false;

  return template.replaceAll(templatePiece, (piece, name?: string) => {
    if (piece === '"') {
      isQuoted = !isQuoted;
    }

    if (name === undefined || !variables.has(name)) {
      return piece;
    }

    const value = variables.get(name);

    if (value === undefined) {
      return "";
    }

    return isQuoted ? quotedText(value) : JSON.stringify(value);
  });
}
