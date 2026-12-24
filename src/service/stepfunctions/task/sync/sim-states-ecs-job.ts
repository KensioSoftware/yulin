import type { JSONValue } from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import { makeSimAwsAccountRootPrincipal } from "../../../aws/caller/sim-aws-account-root-principal.js";
import type { SimEcsTaskDetail } from "../../../ecs/task/sim-ecs-task-detail.js";
import { simStatesUpperMembers } from "../service/sim-states-member-case.js";
import { simStatesServiceResult } from "../service/sim-states-service-call.js";
import type { SimStatesTaskRequest } from "../sim-states-task-target.js";
import { simStatesBestEffort } from "./sim-states-best-effort.js";
import { pollSimStatesJob } from "./sim-states-job-poll.js";
import {
  simStatesJobMember,
  type SimStatesJob,
  simStatesJobFailure,
} from "./sim-states-job.js";

/**
 * The ECS tasks one `RunTask` started, which the state waits for to stop.
 *
 * The state's result is the stopped task, or the first of them where `Count`
 * asked for several. A task that never started, that was stopped, or one of
 * whose containers exited with anything but 0 fails the state once they have
 * all stopped.
 */
export const simStatesEcsJob: SimStatesJob = {
  follow(started: JSONValue, request: SimStatesTaskRequest): Promise<void> {
    const { caller, hold, scope, simAws } = request;
    const ecs = simAws
      .accountRegionScope(scope.accountId, scope.regionName)
      .ecs();
    const { clusterArn, taskArns } = startedTasks(started);
    // Step Functions learns that a task stopped from an event, whatever the
    // execution role may describe.
    const watcher = makeSimAwsAccountRootPrincipal(scope.accountId);

    taskArns.forEach((task) => {
      hold.jobs.add(async () => {
        await simStatesBestEffort(async () =>
          ecs.stopTask({ input: { cluster: clusterArn, task } }, { caller }),
        );
      });
    });
    pollSimStatesJob(hold, async () => {
      const { tasks = [] } = await ecs.describeTasks(
        { input: { cluster: clusterArn, tasks: taskArns } },
        { caller: watcher },
      );

      if (tasks.some(({ lastStatus }) => lastStatus !== "STOPPED")) {
        return;
      }

      const failed = tasks.find((task) => !isSuccessful(task));
      const result = simStatesUpperMembers(
        simStatesServiceResult(failed ?? tasks[0]),
      );

      return failed === undefined
        ? { kind: "answered", result }
        : simStatesJobFailure(result);
    });

    return Promise.resolve();
  },
};

/**
 * The tasks a `RunTask` started, read from the response as the integration
 * writes it.
 */
function startedTasks(started: JSONValue): {
  readonly clusterArn: string;
  readonly taskArns: readonly string[];
} {
  const held = isRecord(started) ? started["Tasks"] : undefined;
  const tasks = Array.isArray(held) ? held : [];

  return {
    clusterArn: simStatesJobMember(tasks[0], "ClusterArn"),
    taskArns: tasks.map((task) => simStatesJobMember(task, "TaskArn")),
  };
}

function isSuccessful(task: SimEcsTaskDetail): boolean {
  return (
    task.stopCode === "EssentialContainerExited" &&
    (task.containers ?? []).every((container) => container.exitCode === 0)
  );
}
