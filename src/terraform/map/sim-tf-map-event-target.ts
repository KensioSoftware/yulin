import { isRecord } from "../../util/type-guard/record.js";
import type { SimCfnTemplateValue } from "../../service/cloudformation/template/value/sim-cfn-template-value.js";
import {
  attribute,
  properties,
  type TerraformMappingContext,
} from "../sim-tf-attributes.js";
import {
  eventTargetBlocks,
  type TerraformEventTargetBlock,
  uncarriedEventTargetBlocks,
} from "./sim-tf-event-target-blocks.js";

/**
 * The one entry of a nested block, which a plan writes as a list.
 */
function blockEntry(
  context: TerraformMappingContext,
  name: string,
): Record<string, unknown> | undefined {
  const value = new Map(Object.entries(context.resource.values)).get(name);
  const entry: unknown = Array.isArray(value) ? value[0] : undefined;

  return isRecord(entry) ? entry : undefined;
}

/**
 * What one block becomes, or nothing where the plan could not resolve a value
 * the block is no use without.
 */
function blockProperty(
  context: TerraformMappingContext,
  { block, names, needs }: TerraformEventTargetBlock,
): Record<string, SimCfnTemplateValue> | undefined {
  const values = new Map(Object.entries(blockEntry(context, block) ?? {}));

  if (needs !== undefined && typeof values.get(needs) !== "string") {
    return undefined;
  }

  const carried = Object.entries(names).flatMap(([name, property]) => {
    const value = values.get(name);

    return value === undefined || value === null
      ? []
      : [[property, value as SimCfnTemplateValue] as const];
  });

  return carried.length === 0 ? undefined : Object.fromEntries(carried);
}

/**
 * How a target is reached and what it is sent.
 */
export function eventTargetSettings(
  context: TerraformMappingContext,
): Record<string, SimCfnTemplateValue> {
  return properties({
    Input: attribute(context, "input"),
    InputPath: attribute(context, "input_path"),
    RoleArn: attribute(context, "role_arn"),
    ...Object.fromEntries(
      eventTargetBlocks.map((block) => [
        block.property,
        blockProperty(context, block),
      ]),
    ),
  });
}

/**
 * The blocks a target declares that `eventTargetSettings` leaves out.
 */
export function lostEventTargetBlocks(
  context: TerraformMappingContext,
): readonly string[] {
  const unresolved = eventTargetBlocks
    .filter((block) => blockProperty(context, block) === undefined)
    .map(({ block }) => block);

  return [...unresolved, ...uncarriedEventTargetBlocks].filter(
    (name) => blockEntry(context, name) !== undefined,
  );
}
