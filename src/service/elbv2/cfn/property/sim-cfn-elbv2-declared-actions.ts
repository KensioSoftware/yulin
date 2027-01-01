import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimElbV2ActionInput } from "../../command/sim-elbv2-shared.command.js";
import type { SimCfnElbV2PropertyReader } from "./sim-cfn-elbv2-property-reader.js";

/**
 * The members of an action that are numbers, booleans and strings holding
 * digits.
 *
 * A template Parameter carries every value as a string, and YAML reads an
 * unquoted port as a number, so CloudFormation accepts either spelling of each.
 */
const numbers = new Set(["Order", "Weight", "DurationSeconds"]);
const booleans = new Set(["Enabled"]);
const digitStrings = new Set(["StatusCode", "Port"]);

function readMember(name: string, value: unknown): unknown {
  if (typeof value === "string" && value.trim() !== "" && numbers.has(name)) {
    return Number(value);
  }

  if ((value === "true" || value === "false") && booleans.has(name)) {
    return value === "true";
  }

  if (typeof value === "number" && digitStrings.has(name)) {
    return String(value);
  }

  return readMembers(value);
}

/**
 * Read a structure or a list the way its members are typed.
 */
function readMembers(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => readMembers(entry));
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([name, member]) => [
      name,
      readMember(name, member),
    ]),
  );
}

/**
 * Read the actions a listener or a rule Resource declares.
 *
 * What comes out is the shape an SDK caller sends, so a declared action is
 * read and refused by the same code.
 */
export function simCfnElbV2DeclaredActions(
  reader: SimCfnElbV2PropertyReader,
  name: string,
): readonly SimElbV2ActionInput[] | undefined {
  return reader
    .structures<SimElbV2ActionInput>(name)
    ?.map((action) => readMembers(action) as SimElbV2ActionInput);
}
