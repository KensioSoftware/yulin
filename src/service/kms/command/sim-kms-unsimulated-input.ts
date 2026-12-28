import { SimKmsValidationException } from "../error/sim-kms.error.js";

/**
 * The request parameters that change what a request does and that this
 * simulation does not model.
 */
export interface SimKmsUnsimulatedInput {
  readonly DryRun?: boolean | undefined;
  readonly GrantTokens?: readonly string[] | undefined;
  readonly Recipient?: object | undefined;
  readonly CustomKeyStoreId?: string | undefined;
  readonly XksKeyId?: string | undefined;
  readonly MultiRegion?: boolean | undefined;
}

/**
 * Refuse a request carrying a parameter this simulation would otherwise drop.
 *
 * A dry run performs nothing, a grant token admits a caller the policies do
 * not, an attested recipient gets a different response, and the rest ask for a
 * kind of key this simulation cannot make.
 */
export function simKmsRefuseUnsimulated(input: SimKmsUnsimulatedInput): void {
  const requested = [
    input.DryRun === true && "DryRun",
    (input.GrantTokens ?? []).length > 0 && "GrantTokens",
    input.Recipient !== undefined && "Recipient",
    input.CustomKeyStoreId !== undefined && "CustomKeyStoreId",
    input.XksKeyId !== undefined && "XksKeyId",
    input.MultiRegion === true && "MultiRegion",
  ].find((name) => name !== false);

  if (requested !== undefined) {
    throw new SimKmsValidationException(
      `${requested} is not simulated by simulated KMS`,
    );
  }
}
