import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim WAFv2 GetRateBasedStatementManagedKeys command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/GetRateBasedStatementManagedKeysCommand/
 */
export interface SimGetRateBasedStatementManagedKeysCommand {
  readonly input: {
    readonly Scope?: string | undefined;
    readonly WebACLName?: string | undefined;
    readonly WebACLId?: string | undefined;
    readonly RuleGroupRuleName?: string | undefined;
    readonly RuleName?: string | undefined;
  };
}

/**
 * The addresses of one version a rate-based rule is limiting.
 */
export interface SimWafManagedKeysOutput {
  readonly IPAddressVersion: "IPV4" | "IPV6";
  readonly Addresses: readonly string[];
}

export interface SimGetRateBasedStatementManagedKeysCommandOutput {
  readonly ManagedKeysIPV4?: SimWafManagedKeysOutput | undefined;
  readonly ManagedKeysIPV6?: SimWafManagedKeysOutput | undefined;
  readonly $metadata: SimResponseMetadata;
}
