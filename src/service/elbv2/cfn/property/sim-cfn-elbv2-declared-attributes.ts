import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimElbV2AttributeView } from "../../attribute/sim-elbv2-attribute-set.js";
import type { SimCfnElbV2PropertyReader } from "./sim-cfn-elbv2-property-reader.js";

/**
 * The attributes a Resource declares, as the strings ELB takes them as.
 *
 * A template can write a value as the number or the boolean it stands for, and
 * CloudFormation sends either one on as a string.
 */
export function simCfnElbV2DeclaredAttributes(
  reader: SimCfnElbV2PropertyReader,
  property: string,
): readonly SimElbV2AttributeView[] {
  const declared = reader.structures<SimCfnTemplateValueRecord>(property) ?? [];

  return declared.map((entry, index) => {
    const { Key: key, Value: value } = entry;

    if (typeof key !== "string") {
      throw reader.refuse(`${property} entry ${String(index)} Key is a string`);
    }

    if (
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean"
    ) {
      throw reader.refuse(
        `${property} entry ${String(index)} Value is a string`,
      );
    }

    return { Key: key, Value: String(value) };
  });
}
