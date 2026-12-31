import type { SimWafForwardedIpConfigInput } from "./address/sim-waf-forwarded-ip.js";
import type { SimWafStatementInput } from "./sim-waf-statement.type.js";
import type { SimWafTextTransformationInput } from "./sim-waf-text-transformation.js";

/**
 * A part of the request a rate limit counts by, with what is done to it first.
 */
export interface SimWafRateComponentInput {
  readonly Name?: string | undefined;
  readonly TextTransformations?:
    | readonly SimWafTextTransformationInput[]
    | undefined;
}

/**
 * Minimal structural WAFv2 RateBasedStatementCustomKey, which names one part
 * of the request.
 */
export interface SimWafRateCustomKeyInput {
  readonly Header?: SimWafRateComponentInput | undefined;
  readonly Cookie?: SimWafRateComponentInput | undefined;
  readonly QueryArgument?: SimWafRateComponentInput | undefined;
  readonly QueryString?: SimWafRateComponentInput | undefined;
  readonly UriPath?: SimWafRateComponentInput | undefined;
  readonly HTTPMethod?: unknown;
  readonly IP?: unknown;
  readonly ForwardedIP?: unknown;
  readonly LabelNamespace?:
    | { readonly Namespace?: string | undefined }
    | undefined;
  readonly ASN?: unknown;
  readonly JA3Fingerprint?: unknown;
  readonly JA4Fingerprint?: unknown;
}

/**
 * Minimal structural WAFv2 RateBasedStatement.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/Interface/RateBasedStatement/
 */
export interface SimWafRateBasedStatementInput {
  readonly Limit?: number | undefined;
  readonly EvaluationWindowSec?: number | undefined;
  readonly AggregateKeyType?: string | undefined;
  readonly ScopeDownStatement?: SimWafStatementInput | undefined;
  readonly CustomKeys?: readonly SimWafRateCustomKeyInput[] | undefined;
  readonly ForwardedIPConfig?: SimWafForwardedIpConfigInput | undefined;
}
