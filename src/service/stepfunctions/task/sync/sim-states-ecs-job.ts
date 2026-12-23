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
 * An ECS task, which the state waits for to stop.
 *
 * The state's result is the stopped task. A task that never started, that was
 * stopped, or one of whose containers exited with anything but 0 fails the
 * state.
 */
export const simStatesEcsJob: SimStatesJob = {
  follow(started: JSONValue, request: SimStatesTaskRequest): Promise<void> {
    const { caller, hold, scope, simAws } = request;
    const ecs = simAws
      .accountRegionScope(scope.accountId, scope.regionName)
      .ecs();
    const { clusterArn, taskArn } = startedTask(started);
    // Step Functions learns that the task stopped from an event, whatever the
    // execution role may describe.
    const watcher = makeSimAwsAccountRootPrincipal(scope.accountId);

    hold.jobs.add(async () => {
      await simStatesBestEffort(async () =>
        ecs.stopTask(
          { input: { cluster: clusterArn, task: taskArn } },
          { caller },
        ),
      );
    });
    pollSimStatesJob(hold, async () => {
      const { tasks } = await ecs.describeTasks(
        { input: { cluster: clusterArn, tasks: [taskArn] } },
        { caller: watcher },
      );
      const task = tasks?.[0];

      if (task?.lastStatus !== "STOPPED") {
        return;
      }

      const result = simStatesUpperMembers(simStatesServiceResult(task));

      return isSuccessful(task)
        ? { kind: "answered", result }
        : simStatesJobFailure(result);
    });

    return Promise.resolve();
  },
};

/**
 * The task a `RunTask` started, read from the response as the integration
 * writes it.
 */
function startedTask(started: JSONValue): {
  readonly clusterArn: string;
  readonly taskArn: string;
} {
  const tasks = isRecord(started) ? started["Tasks"] : undefined;
  const task = Array.isArray(tasks) ? tasks[0] : undefined;

  return {
    clusterArn: simStatesJobMember(task, "ClusterArn"),
    taskArn: simStatesJobMember(task, "TaskArn"),
  };
}

function isSuccessful(task: SimEcsTaskDetail): boolean {
  return (
    task.stopCode === "EssentialContainerExited" &&
    (task.containers ?? []).every((container) => container.exitCode === 0)
  );
}
