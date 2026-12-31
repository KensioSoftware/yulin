import { isRecord } from "../../../util/type-guard/record.js";
import type { SimCfnTemplateValue } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/** The statements that name another WAFv2 resource by its ARN. */
const referenceStatements = new Set([
  "IPSetReferenceStatement",
  "RegexPatternSetReferenceStatement",
  "RuleGroupReferenceStatement",
]);

/**
 * Write the rules of a template the way the WAFv2 API spells them.
 *
 * The two agree on everything but the ARN in a statement naming another
 * resource. CloudFormation calls that `Arn` and the API calls it `ARN`. The
 * statement can be nested inside another at any depth.
 */
export function simCfnWafApiSpelling(
  value: SimCfnTemplateValue,
): SimCfnTemplateValue {
  if (Array.isArray(value)) {
    return value.map((item) => simCfnWafApiSpelling(item));
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, member]) => [
      key,
      referenceStatements.has(key)
        ? withApiArn(member)
        : simCfnWafApiSpelling(member),
    ]),
  );
}

function withApiArn(statement: SimCfnTemplateValue): SimCfnTemplateValue {
  if (!isRecord(statement)) {
    return statement;
  }

  return Object.fromEntries(
    Object.entries(statement).map(([key, member]) => [
      key === "Arn" ? "ARN" : key,
      member,
    ]),
  );
}
