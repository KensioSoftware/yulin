import type { SimEcsTaskDefinition } from "../../task-definition/sim-ecs-task-definition.js";
import type { SimEcsTask } from "../../task/sim-ecs-task.js";
import { SimEcsRememberedRun } from "./run-task-remembered.js";
import type { SimRunTaskCommandInput } from "./run-task.command.js";

interface SimEcsStartedRun {
  readonly clusterName: string;
  readonly input: SimRunTaskCommandInput;
  readonly taskDefinition: SimEcsTaskDefinition;
  readonly tasks: readonly SimEcsTask[];
  readonly at: Date;
}

/**
 * The `RunTask` requests that carried a client token.
 *
 * A token is remembered per cluster. A second request with the same token and
 * the same parameters gets the tasks of the first and starts none, and one
 * with other parameters is refused.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ECS_Idempotency.html
 */
export class SimEcsRunTaskTokens {
  private readonly runs = new Map<string, SimEcsRememberedRun>();

  private static keyFor(clusterName: string, token: string): string {
    return `${clusterName}/${token}`;
  }

  /**
   * What an earlier request with this token started, where there was one.
   */
  find(
    clusterName: string,
    input: SimRunTaskCommandInput,
    now: Date,
  ): SimEcsRememberedRun | undefined {
    this.forgetExpired(now);

    return input.clientToken === undefined
      ? undefined
      : this.runs.get(
          SimEcsRunTaskTokens.keyFor(clusterName, input.clientToken),
        );
  }

  /**
   * Remember what a request started, where it carried a token.
   */
  remember(started: SimEcsStartedRun): void {
    const { clusterName, input } = started;

    if (input.clientToken !== undefined) {
      this.runs.set(
        SimEcsRunTaskTokens.keyFor(clusterName, input.clientToken),
        new SimEcsRememberedRun(started),
      );
    }
  }

  private forgetExpired(now: Date): void {
    for (const [key, run] of this.runs) {
      if (run.isExpired(now)) {
        this.runs.delete(key);
      }
    }
  }
}
