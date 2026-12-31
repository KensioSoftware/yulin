import { isDeepStrictEqual } from "node:util";
import { SimEcsConflictException } from "../../error/sim-ecs.error.js";
import type { SimEcsTaskDetail } from "../../task/sim-ecs-task-detail.js";
import type { SimEcsTask } from "../../task/sim-ecs-task.js";
import type { SimRunTaskCommandInput } from "./run-task.command.js";

const hourMilliseconds = 60 * 60 * 1000;

/**
 * How long a client token is remembered for at most.
 */
const maximumTokenAge = 24 * hourMilliseconds;

interface SimEcsRememberedRun {
  readonly input: SimRunTaskCommandInput;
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
   * Whether a token has outlived the shorter of its two limits.
   *
   * It lasts 24 hours, or an hour past the last of its tasks stopping.
   */
  private static isExpired(run: SimEcsRememberedRun, now: Date): boolean {
    const stopTimes = run.tasks.map(
      (task) => task.stoppedAt?.getTime() ?? Infinity,
    );

    return (
      now.getTime() >=
      Math.min(
        run.at.getTime() + maximumTokenAge,
        Math.max(...stopTimes) + hourMilliseconds,
      )
    );
  }

  /**
   * One task of a repeated request. A stopped one comes back with less.
   */
  private static repeated(task: SimEcsTask): SimEcsTaskDetail {
    const { taskArn, lastStatus, desiredStatus } = task;

    return lastStatus === "STOPPED"
      ? { taskArn, lastStatus, desiredStatus }
      : task.toOutput({ tags: true });
  }

  /**
   * What an earlier request with this token started, where there was one.
   */
  find(
    clusterName: string,
    input: SimRunTaskCommandInput,
    now: Date,
  ): readonly SimEcsTaskDetail[] | undefined {
    const run = this.runs.get(
      SimEcsRunTaskTokens.keyFor(clusterName, input.clientToken ?? ""),
    );

    if (run === undefined || SimEcsRunTaskTokens.isExpired(run, now)) {
      return undefined;
    }

    if (!isDeepStrictEqual(run.input, input)) {
      throw new SimEcsConflictException(
        "The clientToken was used by an earlier RunTask request with other " +
          "parameters.",
        run.tasks.map((task) => task.taskArn),
      );
    }

    return run.tasks.map((task) => SimEcsRunTaskTokens.repeated(task));
  }

  /**
   * Remember what a request started, where it carried a token.
   */
  remember(
    clusterName: string,
    input: SimRunTaskCommandInput,
    tasks: readonly SimEcsTask[],
    at: Date,
  ): void {
    if (input.clientToken === undefined) {
      return;
    }

    this.runs.set(SimEcsRunTaskTokens.keyFor(clusterName, input.clientToken), {
      input: structuredClone(input),
      tasks,
      at,
    });
  }
}
