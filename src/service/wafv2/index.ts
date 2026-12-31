export { SimWafV2, type SimWafEvaluationRequest } from "./sim-wafv2.js";
export type { SimWafV2Properties } from "./sim-wafv2-commands.js";
export type { SimWafRequestOptions } from "./command/sim-wafv2-request-options.js";
export {
  type SimWafScope,
  simWafCloudFrontRegion,
  simWafScopePath,
} from "./scope/sim-waf-scope.js";
export {
  simWafArn,
  type SimWafArnParts,
  simWafArnParts,
  simWafArnPrefix,
  type SimWafResourceKind,
} from "./sim-wafv2-arn.js";
export { SimWafSets } from "./sim-wafv2-sets.js";
export { SimWafRuleGroups } from "./sim-wafv2-rule-groups.js";
export {
  type SimWafClientOrigin,
  type SimWafClientOriginDeclaration,
  SimWafClientOrigins,
} from "./address/sim-waf-client-origins.js";
export { SimWafRuleGroup } from "./rule-group/sim-waf-rule-group.js";
export type {
  SimWafRuleGroupConfiguration,
  SimWafRuleGroupReferenceStatementInput,
} from "./rule-group/sim-waf-rule-group.type.js";
export { SimWafAssociations } from "./association/sim-waf-associations.js";
export {
  simWafApiGatewayResourceType,
  type SimWafProtectedResource,
  simWafProtectedResource,
  type SimWafProtectedResourceType,
  simWafProtectedResourceTypes,
  simWafUserPoolResourceType,
} from "./association/sim-waf-protected-resource.js";
export {
  SimWafNoProtectedResources,
  type SimWafProtectedResources,
} from "./association/sim-waf-protected-resources.js";
export {
  SimWafNoProtection,
  type SimWafProtectedRequest,
  type SimWafProtection,
} from "./association/sim-waf-protection.js";
export {
  SimWafInspected,
  SimWafRequestInspection,
} from "./association/sim-waf-request-inspection.js";
export { SimWafRestApiStage } from "./association/sim-waf-rest-api-stage.js";
export { SimWafUserPool } from "./association/sim-waf-user-pool.js";
export {
  SimWafUnsimulatedResource,
  type SimWafUnsimulatedResourceType,
  simWafUnsimulatedResourceTypes,
} from "./association/sim-waf-unsimulated-resource.js";
export type { SimWafUnsimulatedPart } from "./resource/sim-waf-unsimulated-part.js";
export {
  SimWafResource,
  type SimWafResourceSummary,
} from "./resource/sim-waf-resource.js";
export { SimWafWebAcl } from "./web-acl/sim-waf-web-acl.js";
export type { SimWafWebAclConfiguration } from "./web-acl/sim-waf-web-acl-configuration.js";
export { SimWafRule } from "./web-acl/sim-waf-rule.js";
export type { SimWafRuleInput } from "./web-acl/sim-waf-rule.type.js";
export { SimWafAction } from "./web-acl/sim-waf-action.js";
export type {
  SimWafActionInput,
  SimWafActionKind,
} from "./web-acl/sim-waf-action.type.js";
export type { SimWafHeader } from "./web-acl/sim-waf-custom-response.type.js";
export {
  SimWafIpSet,
  type SimWafIpAddressVersion,
} from "./ip-set/sim-waf-ip-set.js";
export { SimWafRegexPatternSet } from "./regex-pattern-set/sim-waf-regex-pattern-set.js";
export type { SimWafDecision } from "./evaluate/sim-waf-decision.js";
export { SimWafRequestLabels } from "./evaluate/sim-waf-request-labels.js";
export {
  SimWafManagedRules,
  type SimWafManagedAddressDeclaration,
  type SimWafManagedMatchDeclaration,
} from "./managed/sim-waf-managed-rules.js";
export type { SimWafBotDeclaration } from "./managed/sim-waf-bot-declaration.js";
export type { SimWafManagedRuleReport } from "./managed/sim-waf-managed-rule-report.js";
export type { SimWafManagedRuleTier } from "./managed/sim-waf-managed-rule.type.js";
export type {
  SimWafManagedRuleGroupStatementInput,
  SimWafExcludedRuleInput,
  SimWafOverrideActionInput,
  SimWafRuleActionOverrideInput,
} from "./managed/sim-waf-managed-group.type.js";
export {
  simWafBlockedHttpResponse,
  type SimWafBlockedResponse,
  simWafDefaultBlockedResponse,
} from "./evaluate/sim-waf-blocked-response.js";
export {
  type SimWafInspectedRequest,
  simWafInspectedRequest,
} from "./evaluate/sim-waf-inspected-request.js";
export { simAwsSourceIpHeaderName } from "../iam/request/sim-aws-source-ip-header.js";
export { simWafHeaderInspectionLimitBytes } from "./statement/sim-waf-field-content.js";
export {
  type SimWafAssociationConfigInput,
  type SimWafBodyInspectionResourceType,
  simWafBodyInspectionLimitBytes,
} from "./web-acl/sim-waf-association-config.js";
export type { SimWafRateBasedStatementInput } from "./statement/sim-waf-rate-based.type.js";
export type { SimWafStatementInput } from "./statement/sim-waf-statement.type.js";
export {
  SimWafAssociatedItemException,
  SimWafDeclarationError,
  SimWafDuplicateItemException,
  SimWafError,
  type SimWafErrorMetadata,
  SimWafInvalidParameterException,
  SimWafNonexistentItemException,
  SimWafOptimisticLockException,
  SimWafUnavailableEntityException,
  SimWafUnsimulatedInputException,
  SimWafUnsupportedAggregateKeyTypeException,
} from "./error/sim-wafv2.error.js";
