import { SimSqsInvalidParameterValue } from "../error/sim-sqs.error.js";
import { simSqsJsonMap } from "./sim-sqs-json-map.js";
import { simSqsRedriveAllowPolicyAttributeName } from "./sim-sqs-queue-attribute-specs.js";

const maximumSourceQueues = 10;
const permissions: ReadonlySet<unknown> = new Set([
  "allowAll",
  "denyAll",
  "byQueue",
]);

function invalidPolicy(value: string, reason: string): Error {
  return new SimSqsInvalidParameterValue(
    `Value ${value} for parameter ${simSqsRedriveAllowPolicyAttributeName} ` +
      `is invalid. Reason: ${reason}.`,
  );
}

/**
 * Read the source queues a policy lists, which `byQueue` requires and the
 * other two permissions refuse.
 */
function parsedSourceArns(
  value: string,
  permission: string,
  arns: unknown,
): readonly string[] {
  if (permission !== "byQueue") {
    if (arns !== undefined) {
      throw invalidPolicy(
        value,
        "sourceQueueArns is only allowed when redrivePermission is byQueue",
      );
    }

    return [];
  }

  const named: readonly unknown[] = Array.isArray(arns) ? arns : [];
  const sources = named.filter((arn) => typeof arn === "string");

  if (
    sources.length === 0 ||
    sources.length > maximumSourceQueues ||
    sources.length !== named.length
  ) {
    throw invalidPolicy(
      value,
      `A byQueue redrivePermission requires sourceQueueArns naming 1 to ` +
        `${String(maximumSourceQueues)} queues`,
    );
  }

  return sources;
}

interface SimSqsRedriveAllowPolicyProperties {
  readonly value: string;
  readonly permission: string;
  readonly sourceQueueArns: readonly string[];
}

/**
 * Which queues may name this one as their dead-letter queue.
 *
 * The string the policy was set with is kept, and `GetQueueAttributes`
 * reports that string.
 */
export class SimSqsRedriveAllowPolicy {
  public readonly value: string;
  private readonly permission: string;
  private readonly sourceQueueArns: readonly string[];

  private constructor(properties: SimSqsRedriveAllowPolicyProperties) {
    this.value = properties.value;
    this.permission = properties.permission;
    this.sourceQueueArns = properties.sourceQueueArns;
  }

  /**
   * Read a redrive allow policy attribute value, refusing one real SQS would
   * refuse.
   */
  static parse(value: string): SimSqsRedriveAllowPolicy {
    const parsed = simSqsJsonMap(value, "Redrive allow policy", (reason) =>
      invalidPolicy(value, reason),
    );
    const permission = parsed["redrivePermission"];

    if (typeof permission !== "string" || !permissions.has(permission)) {
      throw invalidPolicy(
        value,
        "redrivePermission must be allowAll, denyAll or byQueue",
      );
    }

    return new this({
      value,
      permission,
      sourceQueueArns: parsedSourceArns(
        value,
        permission,
        parsed["sourceQueueArns"],
      ),
    });
  }

  /**
   * Whether a queue may name this one as its dead-letter queue.
   */
  permits(sourceQueueArn: string): boolean {
    return (
      this.permission === "allowAll" ||
      this.sourceQueueArns.includes(sourceQueueArn)
    );
  }

  /**
   * Whether another policy allows the same queues, which is the question a
   * repeated `CreateQueue` asks.
   */
  matches(other: SimSqsRedriveAllowPolicy): boolean {
    return (
      this.permission === other.permission &&
      this.sourceQueueArns.length === other.sourceQueueArns.length &&
      this.sourceQueueArns.every((arn) => other.sourceQueueArns.includes(arn))
    );
  }
}
