// oxlint-disable security/detect-object-injection -- keys come from the
// Payload Template being evaluated, into an object built here.
import type { JSONObject, JSONValue } from "../../../util/type-guard/json.js";
import { isRecord } from "../../../util/type-guard/record.js";
import { SimStatesUnsimulatedInput } from "../error/sim-step-functions.error.js";
import { readSimStatesExpression } from "./sim-states-expression.js";

const resolvedKeySuffix = ".$";

/**
 * Build a value from a Payload Template.
 *
 * `Parameters`, `ResultSelector` and `ItemSelector` are all Payload Templates.
 * A field whose name ends in `.$` takes its value from a Reference Path or an
 * intrinsic function, and the `.$` comes off the name. Every other field is
 * copied as it stands, with objects and arrays walked so a `.$` field nested
 * inside one is still resolved.
 *
 * A path rooted at `$$` reads the context object the caller was given. One
 * given none reads nothing there, and the field fails the state.
 */
export function evaluateSimStatesPayloadTemplate(
  template: JSONValue,
  document: JSONValue,
  context: JSONValue = null,
): JSONValue {
  if (Array.isArray(template)) {
    return template.map((element) =>
      evaluateSimStatesPayloadTemplate(element, document, context),
    );
  }

  if (!isRecord(template)) {
    return template;
  }

  const built: JSONObject = {};

  for (const [key, value] of Object.entries(template)) {
    const resolved = key.endsWith(resolvedKeySuffix);
    const field = resolved ? key.slice(0, -resolvedKeySuffix.length) : key;

    if (Object.hasOwn(built, field)) {
      throw new SimStatesUnsimulatedInput(
        `${key} and another field of this Payload Template both build ` +
          `${field}, so one of them would be lost.`,
      );
    }

    built[field] = resolved
      ? resolveField(key, value, document, context)
      : evaluateSimStatesPayloadTemplate(value, document, context);
  }

  return built;
}

/**
 * Resolve one `.$` field to the value it names.
 */
function resolveField(
  key: string,
  value: JSONValue,
  document: JSONValue,
  context: JSONValue,
): JSONValue {
  if (typeof value !== "string") {
    throw new SimStatesUnsimulatedInput(
      `${key} ends in .$, so its value has to be a Reference Path or an ` +
        "intrinsic function written as a string.",
    );
  }

  return readSimStatesExpression(key, value, document, context);
}
