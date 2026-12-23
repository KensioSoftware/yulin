import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimEventTargetType } from "../../target/sim-event-target.js";
import type { SimCfnEventRuleTargetReport } from "./sim-cfn-event-rule-targets.js";

/**
 * The target properties a template writes as strings.
 */
const textProperties = ["Input", "InputPath", "RoleArn"] as const;

/**
 * The target properties a template writes as objects, which PutTargets reads.
 */
const objectProperties = [
  "InputTransformer",
  "SqsParameters",
  "KinesisParameters",
  "EcsParameters",
] as const;

const readProperties: ReadonlySet<string> = new Set([
  "Id",
  "Arn",
  "DeadLetterConfig",
  "RetryPolicy",
  ...textProperties,
  ...objectProperties,
]);

/**
 * The `EcsParameters` a template can carry that decide nothing here.
 */
const readEcsParameters: ReadonlySet<string> = new Set([
  "TaskDefinitionArn",
  "TaskCount",
  "LaunchType",
  "PlatformVersion",
  "NetworkConfiguration",
  "CapacityProviderStrategy",
]);

/**
 * Read what a target sends and what it is reached as.
 *
 * A property this simulation gives no behaviour to is recorded and left out.
 * What the values may be is left to PutTargets, and a template and an SDK
 * caller are refused the same way.
 */
export function simCfnEventRuleTargetInput(
  target: Record<string, unknown>,
  report: SimCfnEventRuleTargetReport,
): SimEventTargetType {
  const written = new Map(Object.entries(target));

  for (const name of written.keys()) {
    if (!readProperties.has(name)) {
      report.ignore(name, `${name} is not simulated on a rule's target`);
    }
  }

  const texts = textProperties.flatMap((name) => {
    const value = written.get(name);

    if (value !== undefined && typeof value !== "string") {
      throw report.refuse(`${name} must be a string`);
    }

    return value === undefined ? [] : [[name, value] as const];
  });
  const objects = objectProperties.flatMap((name) => {
    const value = written.get(name);

    if (value !== undefined && !isRecord(value)) {
      throw report.refuse(`${name} must be an object`);
    }

    return value === undefined
      ? []
      : [
          [
            name,
            name === "EcsParameters" ? ecsParameters(value, report) : value,
          ] as const,
        ];
  });

  return Object.fromEntries<unknown>([...texts, ...objects]);
}

/**
 * The ECS parameters a simulated task can be run from.
 */
function ecsParameters(
  parameters: Record<string, unknown>,
  report: SimCfnEventRuleTargetReport,
): Record<string, unknown> {
  const entries = Object.entries(parameters);

  for (const [name] of entries) {
    if (!readEcsParameters.has(name)) {
      report.ignore(
        `EcsParameters.${name}`,
        `${name} is not simulated on an ECS target`,
      );
    }
  }

  return Object.fromEntries(
    entries.filter(([name]) => readEcsParameters.has(name)),
  );
}
