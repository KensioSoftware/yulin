import { SimStatesValidationError } from "../../error/sim-states-task-token.error.js";
import type { SimStatesExecutionStore } from "../../execution/sim-states-execution-store.js";
import type { SimStateMachineStore } from "../../machine/sim-state-machine-store.js";
import { requireSimStateMachine } from "../machine/sim-state-machine-lookup.js";
import type {
  SimListExecutionsCommand,
  SimListExecutionsCommandOutput,
} from "./execution.command.js";

interface SimStatesExecutionListProperties {
  readonly stateMachines: SimStateMachineStore;
  readonly executions: SimStatesExecutionStore;
}

const defaultPage = 100;
const maximumPage = 1000;
const statuses = ["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED"];

/**
 * The command that lists the executions of one state machine.
 */
export class SimStatesExecutionList {
  readonly #properties: SimStatesExecutionListProperties;

  constructor(properties: SimStatesExecutionListProperties) {
    this.#properties = properties;
  }

  /**
   * List a state machine's executions a page at a time, the most recently
   * started first.
   */
  handle(command: SimListExecutionsCommand): SimListExecutionsCommandOutput {
    const { maxResults, nextToken, stateMachineArn, statusFilter } =
      command.input;
    const { arn } = requireSimStateMachine(
      this.#properties.stateMachines,
      stateMachineArn,
      "ListExecutions",
    );

    checkStatus(statusFilter);

    const executions = this.#properties.executions.forStateMachine(arn);
    const from = pageStart(
      nextToken,
      executions.map((execution) => execution.arn),
    );
    const listed = executions
      .slice(from)
      .filter(({ status }) => (statusFilter ?? status) === status);
    const page = listed.slice(0, pageSize(maxResults));
    const following = listed.at(page.length);

    return {
      executions: page.map((execution) => ({
        executionArn: execution.arn,
        stateMachineArn: execution.stateMachineArn,
        name: execution.name,
        status: execution.status,
        startDate: execution.startDate,
        ...(execution.stopDate !== undefined && {
          stopDate: execution.stopDate,
        }),
      })),
      ...(following !== undefined && { nextToken: following.arn }),
    };
  }
}

function checkStatus(statusFilter: string | undefined): void {
  if (statusFilter !== undefined && !statuses.includes(statusFilter)) {
    throw new SimStatesValidationError(
      `${statusFilter} is not an execution status. It is one of ` +
        `${statuses.join(", ")}.`,
    );
  }
}

/**
 * How many executions one page holds. Asking for 0 asks for the default.
 */
function pageSize(wanted = 0): number {
  if (!Number.isSafeInteger(wanted) || wanted < 0 || wanted > maximumPage) {
    throw new SimStatesValidationError(
      `maxResults is ${String(wanted)}. It is a whole number from 0 to ` +
        `${String(maximumPage)}.`,
    );
  }

  return wanted === 0 ? defaultPage : wanted;
}

/**
 * Where a page starts among all of a state machine's executions.
 *
 * A token is the ARN of an execution. It holds while new executions start in
 * front of that one, and when that one changes to a status the listing leaves
 * out.
 */
function pageStart(
  nextToken: string | undefined,
  arns: readonly string[],
): number {
  if (nextToken === undefined) {
    return 0;
  }

  const at = arns.indexOf(nextToken);

  if (at === -1) {
    throw new SimStatesValidationError(`Invalid Token: ${nextToken}`);
  }

  return at;
}
