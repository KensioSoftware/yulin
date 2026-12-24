import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isSimEventTargetService } from "../../target/sim-event-target-resource.js";
import type { SimEventTargetType } from "../../target/sim-event-target.js";
import { simCfnEventRuleTargetDelivery } from "./sim-cfn-event-rule-target-delivery.js";
import { simCfnEventRuleTargetInput } from "./sim-cfn-event-rule-target-input.js";

/**
 * How reading a rule's targets reports what it finds.
 */
export interface SimCfnEventRuleTargetReport {
  /** Build the error a template AWS would refuse fails with. */
  readonly refuse: (reason: string) => Error;

  /** Record a part of the template that is left out of the rule. */
  readonly ignore: (path: string, reason: string) => void;
}

/**
 * A whole ARN. Some services leave the Region or the Account empty.
 */
const wholeArn = /^arn:[^:]+:(?<service>[^:]+):[^:]*:[^:]*:.+$/u;

/**
 * Whether an ARN names a service this simulation does not deliver to.
 *
 * A value that is no whole ARN is left for PutTargets to refuse, as AWS
 * would.
 */
function namesUnsimulatedService(arn: string): boolean {
  const service = wholeArn.exec(arn)?.groups?.["service"];

  return service !== undefined && !isSimEventTargetService(service);
}

/**
 * Read one entry of a rule's inline `Targets` list.
 *
 * A target in a service this simulation does not deliver to is left out and
 * recorded. The rule's other targets still receive what it matches.
 */
function readTarget(
  target: unknown,
  report: SimCfnEventRuleTargetReport,
): readonly SimEventTargetType[] {
  const { refuse, ignore } = report;

  if (!isRecord(target)) {
    throw refuse("each entry of Targets is an object");
  }

  const id = target["Id"];

  if (typeof id !== "string" || id === "") {
    throw refuse("each entry of Targets needs an Id");
  }

  const arn = target["Arn"];

  if (typeof arn !== "string" || arn === "") {
    throw refuse(`target ${id} needs an Arn`);
  }

  if (namesUnsimulatedService(arn)) {
    ignore(
      `Targets.${id}`,
      `simulated EventBridge does not deliver to ${arn}, so the rule is ` +
        `created without this target`,
    );

    return [];
  }

  const refuseTarget = (reason: string): Error =>
    refuse(`target ${id} ${reason}`);

  return [
    {
      Id: id,
      Arn: arn,
      ...simCfnEventRuleTargetInput(target, {
        refuse: refuseTarget,
        ignore: (name, reason) => {
          ignore(`Targets.${id}.${name}`, reason);
        },
      }),
      ...simCfnEventRuleTargetDelivery(target, refuseTarget),
    },
  ];
}

/**
 * Read a rule's inline `Targets` list.
 *
 * A rule with no targets is a rule that matches events and sends them nowhere,
 * which real EventBridge lets you have, so an absent list is none rather than a
 * refusal.
 */
export function simCfnEventRuleTargets(
  targets: SimCfnTemplateValue | undefined,
  report: SimCfnEventRuleTargetReport,
): readonly SimEventTargetType[] {
  if (targets === undefined) {
    return [];
  }

  if (!Array.isArray(targets)) {
    throw report.refuse("Targets is a list");
  }

  return targets.flatMap((target) => readTarget(target, report));
}
