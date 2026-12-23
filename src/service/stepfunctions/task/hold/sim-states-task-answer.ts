import type { JSONValue } from "../../../../util/type-guard/json.js";

/**
 * How one attempt at a task ended, whoever said so.
 *
 * The call the task made, a job it waited for, a task token coming back and a
 * timeout running out all end an attempt with one of these.
 */
export type SimStatesTaskAnswer =
  | { readonly kind: "answered"; readonly result: JSONValue }
  | {
      readonly kind: "failed";
      readonly error: string;
      readonly cause: string | undefined;
    };
