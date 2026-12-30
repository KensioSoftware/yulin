import { SimBedrockValidationException } from "../error/sim-bedrock.error.js";

/**
 * The service tiers a request can ask for. `default` is the Standard tier.
 *
 * https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ServiceTier.html
 */
const tiers = ["priority", "default", "flex", "reserved"] as const;

export type SimBedrockServiceTierType = (typeof tiers)[number];

/**
 * The service tier as `Converse` and `ConverseStream` answer with it.
 */
export interface SimBedrockServiceTier {
  readonly type: SimBedrockServiceTierType;
}

/**
 * The service tier as a `Converse` or `ConverseStream` request carries it.
 */
export interface SimBedrockRequestServiceTier {
  readonly type?: string | null | undefined;
}

/**
 * Read the tier an `InvokeModel` request names, refusing one Bedrock has no
 * name for.
 */
export function simBedrockInvokeServiceTier(
  requested: string | undefined,
): SimBedrockServiceTierType | undefined {
  return requested === undefined
    ? undefined
    : knownTier(requested, "serviceTier");
}

/**
 * Read the tier a conversation asks for. A `serviceTier` must carry a `type`.
 *
 * A request body read off the wire can hold a JSON null, which counts as a
 * member the request left out.
 */
export function simBedrockConverseServiceTier(
  requested: SimBedrockRequestServiceTier | null | undefined,
): SimBedrockServiceTierType | undefined {
  if (requested === undefined || requested === null) {
    return undefined;
  }

  const member = "serviceTier.type";

  if (requested.type === undefined || requested.type === null) {
    throw new SimBedrockValidationException(
      `1 validation error detected: Value null at '${member}' failed to ` +
        `satisfy constraint: Member must not be null`,
    );
  }

  return knownTier(requested.type, member);
}

function knownTier(value: string, member: string): SimBedrockServiceTierType {
  const known = tiers.find((tier) => tier === value);

  if (known === undefined) {
    throw new SimBedrockValidationException(
      `1 validation error detected: Value '${value}' at '${member}' failed ` +
        `to satisfy constraint: Member must satisfy enum value set: ` +
        `[${tiers.join(", ")}]`,
    );
  }

  return known;
}
