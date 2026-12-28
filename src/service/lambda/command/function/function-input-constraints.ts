import {
  requireLambdaInteger,
  requireLambdaLength,
  requireLambdaPattern,
} from "../../function/settings/sim-lambda-validated-member.js";

/**
 * The members CreateFunction and UpdateFunctionConfiguration hold to the same
 * bounds.
 */
interface SimLambdaBoundedFunctionInput {
  readonly Description?: string | undefined;
  readonly Handler?: string | undefined;
  readonly MemorySize?: number | undefined;
  readonly Timeout?: number | undefined;
}

/**
 * Refuse a setting outside the bounds the Lambda API documents for it.
 */
export function requireLambdaFunctionBounds(
  input: SimLambdaBoundedFunctionInput,
): void {
  requireLambdaLength("description", input.Description, 256);
  requireLambdaLength("handler", input.Handler, 128);
  requireLambdaPattern("handler", input.Handler, /^\S*$/);
  requireLambdaInteger("memorySize", input.MemorySize, {
    minimum: 128,
    maximum: 32_768,
  });
  requireLambdaInteger("timeout", input.Timeout, {
    minimum: 1,
    maximum: 1800,
  });
}
