import { jsonStringify } from "../../../util/type-guard/json.js";
import type {
  SimIamPolicyDocument,
  SimIamPolicyDocumentStatement,
} from "../../iam/policy/sim-iam-policy.js";
import { SimEventBridgePolicyLengthExceededException } from "../error/sim-event-bridge.error.js";

/**
 * The largest policy a bus takes, in bytes.
 */
const maximumPolicyBytes = 10_240;

/**
 * The statements of a policy document, which may hold one outside a list.
 */
export function simEventBusPolicyStatements(
  document: SimIamPolicyDocument | undefined,
): readonly SimIamPolicyDocumentStatement[] {
  return [document?.Statement ?? []].flat();
}

/**
 * The resource policy of one event bus.
 *
 * It is what admits another Account, since a caller there has no identity
 * policy this Account's owner controls. Sim IAM evaluates it for every request
 * that names the bus.
 */
export class SimEventBusPolicy {
  private held: SimIamPolicyDocument | undefined;

  /**
   * The policy, or nothing for a bus that was never given one.
   */
  get document(): SimIamPolicyDocument | undefined {
    return this.held;
  }

  /**
   * The policy as the JSON DescribeEventBus reports.
   */
  get json(): string | undefined {
    return this.held === undefined ? undefined : jsonStringify(this.held);
  }

  /**
   * Replace the whole policy.
   */
  replace(document: SimIamPolicyDocument): void {
    if (Buffer.byteLength(jsonStringify(document)) > maximumPolicyBytes) {
      throw new SimEventBridgePolicyLengthExceededException(
        `The policy is over ${String(maximumPolicyBytes)} bytes, which is ` +
          `the most an event bus takes.`,
      );
    }

    this.held = document;
  }

  /**
   * Add one statement, replacing the statement of the same `Sid`.
   */
  put(statement: SimIamPolicyDocumentStatement): void {
    this.replace({
      ...(this.held ?? { Version: "2012-10-17" }),
      Statement: [...this.withoutStatement(statement.Sid), statement],
    });
  }

  /**
   * Take one statement away, answering whether the policy had it.
   *
   * A policy left with no statements is no policy.
   */
  remove(sid: string): boolean {
    const kept = this.withoutStatement(sid);
    const hadStatement =
      kept.length < simEventBusPolicyStatements(this.held).length;

    this.held =
      kept.length === 0 ? undefined : { ...this.held, Statement: kept };

    return hadStatement;
  }

  /**
   * Take the whole policy away.
   */
  clear(): void {
    this.held = undefined;
  }

  private withoutStatement(
    sid: string | undefined,
  ): readonly SimIamPolicyDocumentStatement[] {
    return simEventBusPolicyStatements(this.held).filter(
      (statement) => statement.Sid !== sid,
    );
  }
}
