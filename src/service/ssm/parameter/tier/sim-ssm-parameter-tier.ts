import { SimSsmValidationException } from "../../error/sim-ssm.error.js";

/**
 * The tiers a stored parameter is in.
 */
export type SimSsmParameterTierName = "Standard" | "Advanced";

/**
 * The content size each tier holds, in bytes.
 */
const maxStandardBytes = 4096;
const maxAdvancedBytes = 8192;

interface SimSsmParameterTierRequest {
  /**
   * The tier the write asked for. `Intelligent-Tiering` leaves the choice to
   * Parameter Store.
   */
  readonly requested: string | undefined;

  /**
   * The tier the parameter is in already.
   */
  readonly existing: SimSsmParameterTierName | undefined;
  readonly value: string;
  readonly hasPolicies: boolean;

  /**
   * The data type of the write, where that data type is advanced only.
   */
  readonly advancedDataType: string | undefined;
}

/**
 * Decide the tier a write puts its parameter in.
 *
 * A parameter can move up to the advanced tier and never back down. A write
 * that names no tier leaves an existing parameter in the one it has, and
 * creates a new parameter in the standard tier.
 */
export function simSsmParameterTier(
  request: SimSsmParameterTierRequest,
): SimSsmParameterTierName {
  const tier = chosenTier(request);

  if (tier === "Standard") {
    refuseAdvancedParameter(request);
  }

  if (Buffer.byteLength(request.value, "utf8") > maxAdvancedBytes) {
    throw new SimSsmValidationException(
      `Advanced tier parameters support a maximum parameter value of ` +
        `${String(maxAdvancedBytes)} characters.`,
    );
  }

  return tier;
}

function chosenTier(
  request: SimSsmParameterTierRequest,
): SimSsmParameterTierName {
  switch (request.requested) {
    case undefined: {
      return request.existing ?? "Standard";
    }
    case "Standard":
    case "Advanced": {
      return request.requested;
    }
    case "Intelligent-Tiering": {
      return needsAdvancedTier(request) ? "Advanced" : "Standard";
    }
    default: {
      throw new SimSsmValidationException(
        `Tier '${request.requested}' must be Standard, Advanced or ` +
          `Intelligent-Tiering`,
      );
    }
  }
}

function needsAdvancedTier(request: SimSsmParameterTierRequest): boolean {
  return (
    request.existing === "Advanced" ||
    request.hasPolicies ||
    request.advancedDataType !== undefined ||
    exceedsStandardTier(request.value)
  );
}

function exceedsStandardTier(value: string): boolean {
  return Buffer.byteLength(value, "utf8") > maxStandardBytes;
}

/**
 * Refuse a standard tier write that only the advanced tier can hold.
 */
function refuseAdvancedParameter(request: SimSsmParameterTierRequest): void {
  if (request.existing === "Advanced") {
    throw new SimSsmValidationException(
      "This parameter uses the advanced-parameter tier. You can't downgrade " +
        "a parameter from the advanced-parameter tier to the " +
        "standard-parameter tier. If necessary, you can delete the advanced " +
        "parameter and recreate it as a standard parameter.",
    );
  }

  if (exceedsStandardTier(request.value)) {
    throw new SimSsmValidationException(
      `Standard tier parameters support a maximum parameter value of ` +
        `${String(maxStandardBytes)} characters. To create a larger ` +
        `parameter value, upgrade the parameter to use the ` +
        `advanced-parameter tier.`,
    );
  }

  if (request.hasPolicies) {
    throw new SimSsmValidationException(
      "Parameter policies need the advanced-parameter tier",
    );
  }

  if (request.advancedDataType !== undefined) {
    throw new SimSsmValidationException(
      `DataType '${request.advancedDataType}' needs the ` +
        `advanced-parameter tier`,
    );
  }
}
