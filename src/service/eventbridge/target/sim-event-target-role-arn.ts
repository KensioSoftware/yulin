import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";
import type { SimEventTargetArn } from "./sim-event-target-arn.js";
import type { SimEventTargetService } from "./sim-event-target-resource.js";

/**
 * The shape an IAM role ARN has.
 */
const roleArnPattern = /^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/u;

/**
 * The services a rule only reaches as a role.
 *
 * Nothing in these has a resource policy EventBridge is admitted by.
 */
const reachedAsRole: ReadonlySet<SimEventTargetService> = new Set([
  "ecs",
  "states",
  "kinesis",
  "firehose",
]);

function refusal(reason: string): SimEventBridgeValidationException {
  return new SimEventBridgeValidationException(
    `Invalid parameter: Targets Reason: ${reason}`,
  );
}

/**
 * Read the role a rule reaches its target as.
 *
 * A target that carries one is reached as that role, and the role's own
 * policies decide. A function, queue or topic without one is reached as the
 * EventBridge service principal, and its resource policy decides. A log group
 * takes no role.
 */
export function simEventTargetRoleArn(
  arn: SimEventTargetArn,
  roleArn: string | undefined,
): string | undefined {
  if (roleArn === undefined || roleArn === "") {
    if (reachedAsRole.has(arn.service)) {
      throw refusal(
        `RoleArn is required for target ${arn.value}. A rule reaches ` +
          `${arn.service} as a role.`,
      );
    }

    return undefined;
  }

  if (arn.service === "logs") {
    throw refusal(`RoleArn is not supported for target ${arn.value}`);
  }

  if (!roleArnPattern.test(roleArn)) {
    throw refusal(
      `'${roleArn}' is not an IAM role ARN. One is ` +
        `arn:aws:iam::<account-id>:role/<role-name>`,
    );
  }

  return roleArn;
}
