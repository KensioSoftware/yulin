import { isDeepStrictEqual } from "node:util";
import { SimEcsConflictException } from "../../error/sim-ecs.error.js";
import type { SimEcsTaskDefinition } from "../../task-definition/sim-ecs-task-definition.js";
import type { SimEcsTaskDetail } from "../../task/sim-ecs-task-detail.js";
import type { SimEcsTask } from "../../task/sim-ecs-task.js";
import type { SimRunTaskCommandInput } from "./run-task.command.js";

const hourMilliseconds = 60 * 60 * 1000;

/**
 * How long a client token is remembered for at most.
 */
const maximumTokenAge = 24 * hourMilliseconds;

interface SimEcsRememberedRunProperties {
  readonly input: SimRunTaskCommandInput;
  readonly taskDefinition: SimEcsTaskDefinition;
  readonly tasks: readonly SimEcsTask[];
  readonly at: Date;
}

/**
 * What one `RunTask` request that carried a client token started.
 */
export class SimEcsRememberedRun {
  private readonly input: SimRunTaskCommandInput;
  private readonly taskDefinition: SimEcsTaskDefinition;
  private readonly tasks: readonly SimEcsTask[];
  private readonly at: Date;

  constructor(properties: SimEcsRememberedRunProperties) {
    this.input = structuredClone(properties.input);
    this.taskDefinition = properties.taskDefinition;
    this.tasks = properties.tasks;
    this.at = properties.at;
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
   * Whether the token has outlived the shorter of its two limits.
   *
   * It lasts 24 hours, or an hour past the last of its tasks stopping.
   */
  isExpired(now: Date): boolean {
    const stopTimes = this.tasks.map(
      (task) => task.stoppedAt?.getTime() ?? Infinity,
    );

    return (
      now.getTime() >=
      Math.min(
        this.at.getTime() + maximumTokenAge,
        Math.max(...stopTimes) + hourMilliseconds,
      )
    );
  }

  /**
   * The revision this run started, where the request is the same one again.
   *
   * It may have been deregistered since. The tasks it started are still the
   * answer to the request.
   */
  revisionFor(input: SimRunTaskCommandInput): SimEcsTaskDefinition | undefined {
    return this.isFor(input) ? this.taskDefinition : undefined;
  }

  /**
   * Answer the same request again, with the tasks it started the first time.
   */
  repeat(input: SimRunTaskCommandInput): readonly SimEcsTaskDetail[] {
    if (!this.isFor(input)) {
      throw new SimEcsConflictException(
        "The clientToken was used by an earlier RunTask request with other " +
          "parameters.",
        this.tasks.map((task) => task.taskArn),
      );
    }

    return this.tasks.map((task) => SimEcsRememberedRun.repeated(task));
  }

  private isFor(input: SimRunTaskCommandInput): boolean {
    return isDeepStrictEqual(this.input, input);
  }
}
