/**
 * One field of a space-delimited log event.
 */
export interface SimLogsDelimitedField {
  /** The field's text, without the brackets or quotation marks around it. */
  readonly text: string;

  /** Where the field starts in the message, marks included. */
  readonly start: number;
}

/**
 * A field in square brackets, one in quotation marks, or a run of anything
 * other than whitespace.
 */
const field = /\[([^\]]*)\](?=\s|$)|"([^"]*)"(?=\s|$)|(\S+)/g;

/**
 * Split a log event message into its space-delimited fields.
 *
 * Text between square brackets or double quotation marks is one field, however
 * many spaces it holds.
 */
export function simLogsDelimitedFields(
  message: string,
): readonly SimLogsDelimitedField[] {
  return message
    .matchAll(field)
    .map((found) => {
      const [whole, bracketed, quoted] = found;

      return { text: bracketed ?? quoted ?? whole, start: found.index };
    })
    .toArray();
}
