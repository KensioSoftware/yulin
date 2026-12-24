import type {
  JSONObject,
  JSONValue,
} from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * Write a field that carries a message as the string the API takes.
 *
 * An optimized integration lets the message be built as JSON, the way
 * `Parameters` build anything else, and sends it as the string a real call
 * carries.
 */
export function simStatesSerialised(
  parameters: JSONObject,
  field: string,
): JSONObject {
  // The field is one an integration names, rather than anything a definition
  // wrote.
  // oxlint-disable-next-line security/detect-object-injection
  const value = parameters[field];

  if (value === undefined || typeof value === "string") {
    return parameters;
  }

  return { ...parameters, [field]: JSON.stringify(value) };
}

/**
 * Serialise the `Detail` of every entry. That is where a `PutEvents` carries
 * its message.
 */
export function simStatesPutEventsRequest(parameters: JSONObject): JSONObject {
  const entries = parameters["Entries"];

  if (!Array.isArray(entries)) {
    return parameters;
  }

  return {
    ...parameters,
    Entries: entries.map((entry) =>
      isRecord(entry) ? simStatesSerialised(entry, "Detail") : entry,
    ),
  };
}

/**
 * Write a `StartExecution` the way the Step Functions API takes it.
 *
 * The integration names the fields with a capital and the API does not, and
 * the input can be written as JSON rather than as the string a real call
 * carries.
 */
export function simStatesStartExecutionRequest(
  parameters: JSONObject,
): JSONObject {
  const input = parameters["Input"];

  return {
    stateMachineArn: parameters["StateMachineArn"] ?? null,
    ...(parameters["Name"] !== undefined && { name: parameters["Name"] }),
    ...(input !== undefined && {
      input: typeof input === "string" ? input : JSON.stringify(input),
    }),
  };
}

/**
 * Answer the way the integration does. The result is the execution that
 * started, and when it started.
 */
export function simStatesStartExecutionAnswer(result: JSONValue): JSONValue {
  if (!isRecord(result)) {
    return result;
  }

  return {
    ExecutionArn: result["executionArn"] ?? null,
    StartDate: result["startDate"] ?? null,
  };
}
