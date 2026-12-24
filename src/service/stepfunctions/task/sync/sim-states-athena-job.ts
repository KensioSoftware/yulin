import type { JSONValue } from "../../../../util/type-guard/json.js";
import { makeSimAwsAccountRootPrincipal } from "../../../aws/caller/sim-aws-account-root-principal.js";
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
 * An Athena query, which the state waits for to finish.
 *
 * The state's result is the finished query as `GetQueryExecution` answers with
 * it. A query that failed or was cancelled fails the state.
 */
export const simStatesAthenaJob: SimStatesJob = {
  follow(started: JSONValue, request: SimStatesTaskRequest): Promise<void> {
    const { caller, hold, scope, simAws } = request;
    const athena = simAws
      .accountRegionScope(scope.accountId, scope.regionName)
      .athena();
    const input = {
      QueryExecutionId: simStatesJobMember(started, "QueryExecutionId"),
    };
    const watcher = makeSimAwsAccountRootPrincipal(scope.accountId);

    hold.jobs.add(async () => {
      await simStatesBestEffort(async () =>
        athena.stopQueryExecution({ input }, { caller }),
      );
    });
    pollSimStatesJob(hold, async () => {
      const answered = await athena.getQueryExecution(
        { input },
        { caller: watcher },
      );
      const state = answered.QueryExecution?.Status?.State;

      if (state === "QUEUED" || state === "RUNNING") {
        return;
      }

      const result = simStatesServiceResult(answered);

      return state === "SUCCEEDED"
        ? { kind: "answered", result }
        : simStatesJobFailure(result);
    });

    return Promise.resolve();
  },
};
