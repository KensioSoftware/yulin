import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import type { SimSsmParameterType } from "../sim-ssm-parameter-type.js";
import { type SimSsmDataType, simSsmDataTypes } from "./sim-ssm-data-type.js";

/**
 * The data types Parameter Store validates against another service.
 */
export const simSsmUnsimulatedDataTypes: ReadonlySet<string> = new Set([
  "aws:ec2:image",
  "aws:ssm:integration",
]);

/**
 * Refuse a value its data type does not accept, and return the data type.
 *
 * Every item of a `StringList` is validated on its own.
 */
export function simSsmRequireDataType(
  name: string,
  type: SimSsmParameterType,
  value: string,
): SimSsmDataType {
  const dataType = namedDataType(name);

  if (!dataType.types.includes(type.value)) {
    throw new SimSsmValidationException(
      `DataType '${name}' does not support a ${type.value} parameter`,
    );
  }

  const items = type.value === "StringList" ? value.split(",") : [value];

  if (items.some((item) => !dataType.accepts(item))) {
    throw new SimSsmValidationException(
      `The parameter value is not valid for DataType '${name}'`,
    );
  }

  return dataType;
}

function namedDataType(name: string): SimSsmDataType {
  const dataType = simSsmDataTypes.get(name);

  if (dataType !== undefined) {
    return dataType;
  }

  if (simSsmUnsimulatedDataTypes.has(name)) {
    throw new SimSsmValidationException(
      `Parameter DataType '${name}' is not simulated. Parameter Store ` +
        `validates such a value against another service.`,
    );
  }

  throw new SimSsmValidationException(
    `Parameter DataType '${name}' is not one Parameter Store has`,
  );
}
