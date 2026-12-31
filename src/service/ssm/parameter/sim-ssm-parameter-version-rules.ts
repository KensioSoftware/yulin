import { SimSsmValidationException } from "../error/sim-ssm.error.js";
import type { SimSsmParameterPolicy } from "./policy/sim-ssm-parameter-policy.js";
import { simSsmParameterPoliciesFrom } from "./policy/sim-ssm-parameter-policies.js";
import type { SimSsmParameterType } from "./sim-ssm-parameter-type.js";
import {
  type SimSsmParameterVersion,
  ssmTextDataType,
} from "./sim-ssm-parameter-version.js";
import {
  simSsmParameterTier,
  type SimSsmParameterTierName,
} from "./tier/sim-ssm-parameter-tier.js";
import { simSsmRequireAllowedPattern } from "./validation/sim-ssm-allowed-pattern.js";
import { simSsmRequireDataType } from "./validation/sim-ssm-data-type-check.js";

const maxDescriptionLength = 1024;

/**
 * The parts of a write that constrain the value or say how it is kept.
 */
export interface SimSsmParameterConstraints {
  readonly description: string | undefined;
  readonly dataType: string | undefined;
  readonly tier: string | undefined;
  readonly allowedPattern: string | undefined;
  readonly policies: string | undefined;
}

/**
 * What a write settled on once its value was accepted.
 */
export interface SimSsmAcceptedConstraints {
  readonly dataType: string;
  readonly tier: SimSsmParameterTierName;
  readonly allowedPattern: string | undefined;
  readonly policies: readonly SimSsmParameterPolicy[];
}

/**
 * Hold a value against what its write and its parameter say about it.
 *
 * The allowed pattern and the policies stay with a parameter until a write
 * names new ones. The data type goes back to `text` on a write naming none.
 */
export function simSsmAcceptedConstraints(
  request: SimSsmParameterConstraints,
  type: SimSsmParameterType,
  value: string,
  previous: SimSsmParameterVersion | undefined,
): SimSsmAcceptedConstraints {
  if ((request.description ?? "").length > maxDescriptionLength) {
    throw new SimSsmValidationException(
      `Description holds at most ${String(maxDescriptionLength)} characters`,
    );
  }

  const allowedPattern = request.allowedPattern ?? previous?.allowedPattern;

  if (allowedPattern !== undefined) {
    simSsmRequireAllowedPattern(allowedPattern, value);
  }

  const dataType = request.dataType ?? ssmTextDataType;
  const { advancedOnly } = simSsmRequireDataType(dataType, type, value);
  const policies = policiesFor(request.policies, previous);

  return {
    allowedPattern,
    dataType,
    policies,
    tier: simSsmParameterTier({
      requested: request.tier,
      existing: previous?.tier,
      value,
      hasPolicies: policies.length > 0,
      advancedDataType: advancedOnly ? dataType : undefined,
    }),
  };
}

function policiesFor(
  requested: string | undefined,
  previous: SimSsmParameterVersion | undefined,
): readonly SimSsmParameterPolicy[] {
  if (requested !== undefined) {
    return simSsmParameterPoliciesFrom(requested);
  }

  return (previous?.policies ?? []).map((policy) => policy.renewed());
}
