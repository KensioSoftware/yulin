/**
 * Read an attribute value as the JSON map real SQS expects it to be, calling
 * `invalid` for the error to refuse anything else with.
 */
export function simSqsJsonMap(
  value: string,
  description: string,
  invalid: (reason: string) => Error,
): Readonly<Record<string, unknown>> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw invalid(`${description} is not valid JSON`);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw invalid(`${description} is not a JSON object`);
  }

  return parsed as Readonly<Record<string, unknown>>;
}
