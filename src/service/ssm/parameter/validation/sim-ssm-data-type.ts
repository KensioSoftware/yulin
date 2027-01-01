import { isIPv4 } from "node:net";
import { AWS_REGION_NAMES } from "../../../aws/sim-aws-region.js";
import type { SimSsmParameterTypeName } from "../sim-ssm-parameter-type.js";
import {
  isSimSsmJsoncDocument,
  isSimSsmJsonDocument,
} from "./sim-ssm-json-document.js";
import {
  isSimSsmEmail,
  isSimSsmFloat,
  isSimSsmHostname,
  isSimSsmInteger,
  isSimSsmIpv6Address,
  isSimSsmUrl,
} from "./sim-ssm-value-formats.js";

/**
 * How Parameter Store validates the values of one data type.
 */
export interface SimSsmDataType {
  readonly accepts: (value: string) => boolean;
  readonly types: readonly SimSsmParameterTypeName[];
  readonly advancedOnly: boolean;
}

const single = ["String", "SecureString"] as const;
const every = ["String", "StringList", "SecureString"] as const;

const regionNames: ReadonlySet<string> = new Set(AWS_REGION_NAMES);

/**
 * The data types a parameter may be given, and what each one accepts.
 *
 * https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-data-types.html
 */
export const simSsmDataTypes: ReadonlyMap<string, SimSsmDataType> = new Map([
  ["text", dataType(() => true, every)],
  ["aws:region", dataType((value) => regionNames.has(value), single)],
  ["aws:account:id", dataType((value) => /^\d{12}$/v.test(value), every)],
  [
    "boolean",
    dataType(
      (value) => /^(?:true|True|TRUE|false|False|FALSE|0|1)$/v.test(value),
      single,
    ),
  ],
  ["integer", dataType(isSimSsmInteger, single)],
  ["float", dataType(isSimSsmFloat, single)],
  ["binary", dataType((value) => /^[01]+$/v.test(value), single)],
  ["hostname", dataType(isSimSsmHostname, single)],
  ["email", dataType(isSimSsmEmail, every)],
  ["ipv4-address", dataType((value) => isIPv4(value), every)],
  ["ipv6-address", dataType(isSimSsmIpv6Address, every)],
  ["url", advancedDataType(isSimSsmUrl)],
  ["json", advancedDataType(isSimSsmJsonDocument)],
  ["jsonc", advancedDataType(isSimSsmJsoncDocument)],
]);

function dataType(
  accepts: SimSsmDataType["accepts"],
  types: SimSsmDataType["types"],
): SimSsmDataType {
  return { accepts, types, advancedOnly: false };
}

function advancedDataType(accepts: SimSsmDataType["accepts"]): SimSsmDataType {
  return { accepts, types: single, advancedOnly: true };
}
