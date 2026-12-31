import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimWafCustomResponseBodies } from "../../web-acl/sim-waf-custom-response.type.js";
import type { SimWafRuleInput } from "../../web-acl/sim-waf-rule.type.js";
import type { SimWafLabelSummaryOutput } from "../managed-rule-group/managed-rule-group.command.js";
import type { SimWafSummaryOutput } from "../web-acl/web-acl.command.js";

/**
 * What a rule group is written with, shared by CreateRuleGroup and
 * UpdateRuleGroup.
 */
export interface SimWafRuleGroupWriteInput {
  readonly Name?: string | undefined;
  readonly Scope?: string | undefined;
  readonly Description?: string | undefined;
  readonly Rules?: readonly SimWafRuleInput[] | undefined;
  readonly VisibilityConfig?: unknown;
  readonly CustomResponseBodies?: SimWafCustomResponseBodies | undefined;
}

/**
 * Minimal structural sim WAFv2 CreateRuleGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/CreateRuleGroupCommand/
 */
export interface SimCreateRuleGroupCommand {
  readonly input: SimCreateRuleGroupCommandInput;
}

export interface SimCreateRuleGroupCommandInput extends SimWafRuleGroupWriteInput {
  readonly Capacity?: number | undefined;
  readonly Tags?: readonly unknown[] | undefined;
}

export interface SimCreateRuleGroupCommandOutput {
  readonly Summary?: SimWafSummaryOutput | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 GetRuleGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/GetRuleGroupCommand/
 */
export interface SimGetRuleGroupCommand {
  readonly input: SimGetRuleGroupCommandInput;
}

export interface SimGetRuleGroupCommandInput {
  readonly Name?: string | undefined;
  readonly Scope?: string | undefined;
  readonly Id?: string | undefined;
  readonly ARN?: string | undefined;
}

/**
 * What GetRuleGroup reports about one rule group.
 */
export interface SimWafRuleGroupOutput {
  readonly Name: string;
  readonly Id: string;
  readonly ARN: string;
  readonly Capacity: number;
  readonly LabelNamespace: string;
  readonly Description: string | undefined;
  readonly Rules: readonly SimWafRuleInput[];
  readonly VisibilityConfig: unknown;
  readonly CustomResponseBodies: SimWafCustomResponseBodies | undefined;
  readonly AvailableLabels: readonly SimWafLabelSummaryOutput[];
  readonly ConsumedLabels: readonly SimWafLabelSummaryOutput[];
}

export interface SimGetRuleGroupCommandOutput {
  readonly RuleGroup?: SimWafRuleGroupOutput | undefined;
  readonly LockToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 UpdateRuleGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/UpdateRuleGroupCommand/
 */
export interface SimUpdateRuleGroupCommand {
  readonly input: SimUpdateRuleGroupCommandInput;
}

export interface SimUpdateRuleGroupCommandInput extends SimWafRuleGroupWriteInput {
  readonly Id?: string | undefined;
  readonly LockToken?: string | undefined;
}

export interface SimUpdateRuleGroupCommandOutput {
  readonly NextLockToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 ListRuleGroups command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/ListRuleGroupsCommand/
 */
export interface SimListRuleGroupsCommand {
  readonly input: SimListRuleGroupsCommandInput;
}

export interface SimListRuleGroupsCommandInput {
  readonly Scope?: string | undefined;
  readonly Limit?: number | undefined;
  readonly NextMarker?: string | undefined;
}

export interface SimListRuleGroupsCommandOutput {
  readonly RuleGroups?: readonly SimWafSummaryOutput[] | undefined;
  readonly NextMarker?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim WAFv2 DeleteRuleGroup command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/command/DeleteRuleGroupCommand/
 */
export interface SimDeleteRuleGroupCommand {
  readonly input: SimDeleteRuleGroupCommandInput;
}

export interface SimDeleteRuleGroupCommandInput {
  readonly Name?: string | undefined;
  readonly Scope?: string | undefined;
  readonly Id?: string | undefined;
  readonly LockToken?: string | undefined;
}

export interface SimDeleteRuleGroupCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
