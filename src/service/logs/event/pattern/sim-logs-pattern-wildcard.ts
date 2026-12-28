/**
 * Match text in full, where `*` in the operand stands for any run of
 * characters.
 *
 * The literal parts between the wildcards are found in order, each at its first
 * place after the one before. One pass over the text settles it.
 */
export function simLogsWildcardMatcher(
  operand: string,
): (text: string) => boolean {
  const [first = "", ...rest] = operand.split("*");
  const last = rest.pop();

  if (last === undefined) {
    return (text) => text === operand;
  }

  return (text) => {
    const end = text.length - last.length;

    if (!text.startsWith(first) || !text.endsWith(last)) {
      return false;
    }

    let position = first.length;

    for (const part of rest) {
      const found = text.indexOf(part, position);

      if (found === -1) {
        return false;
      }

      position = found + part.length;
    }

    return position <= end;
  };
}
