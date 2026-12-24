import type { JSONObject, JSONValue } from "../../../util/type-guard/json.js";
import { simStatesTokenContext } from "../data/sim-states-context-object.js";
import { simStatesEffectiveInput } from "../data/sim-states-data-flow.js";
import type { SimStatesTaskState } from "../definition/sim-states-state.js";
import { simStatesTaskLimits } from "../retry/sim-states-task-timeouts.js";
import type { SimStatesTaskAnswer } from "../task/hold/sim-states-task-answer.js";
import { SimStatesTaskHold } from "../task/hold/sim-states-task-hold.js";
import { simStatesTaskOutcome } from "./sim-states-task-outcome.js";
import { simStatesFailureFrom } from "./sim-states-failure.js";
import type {
  SimStatesSettledOutcome,
  SimStatesStateContext,
  SimStatesStateOutcome,
} from "./sim-states-state-outcome.js";

/**
 * A `Task` state, which does its work outside the state machine.
 *
 * The data-flow fields apply around the work the way they do around any other
 * state. `InputPath` and `Parameters` build what the task is sent, and
 * `ResultSelector`, `ResultPath` and `OutputPath` shape what comes back.
 * `ResultPath` reads the state's raw input, so a task can put its result
 * beside the input it was given.
 *
 * A task waiting for a job or for its token suspends the walk once its work has
 * been asked for, and carries on when the answer arrives. Every other task
 * answers with the response to the call it made. The state's timeouts run
 * against all three.
 */
export async function runSimStatesTask(
  state: SimStatesTaskState,
  input: JSONValue,
  context: SimStatesStateContext,
): Promise<SimStatesStateOutcome> {
  const hold = new SimStatesTaskHold({
    stateName: context.stateName,
    background: context.background,
    limits: simStatesTaskLimits(state, input, context.contextObject),
  });
  const payload = simStatesEffectiveInput(
    input,
    state,
    taskContext(state, hold, context),
  );
  const outcome = (answer: SimStatesTaskAnswer): SimStatesSettledOutcome =>
    simStatesTaskOutcome(state, input, answer, context);

  hold.whenClosed(
    context.record.whenAbandoned(() => {
      hold.abandon();
    }),
  );
  hold.timers.start();

  // The work can outlast the attempt, where a handler is still running when the
  // timeout fires.
  await Promise.race([startWork(state, payload, hold, context), hold.closed]);

  const answered = hold.takeAnswer();

  if (answered !== undefined) {
    return outcome(answered);
  }

  hold.onAnswer(async (answer) => {
    await context.resume(outcome(answer));
  });

  return { kind: "pending" };
}

/**
 * The context object a task's `Parameters` read, which carries the token of a
 * task that waits for one.
 */
function taskContext(
  state: SimStatesTaskState,
  hold: SimStatesTaskHold,
  context: SimStatesStateContext,
): JSONObject {
  if (state.target.waitsFor !== "token") {
    return context.contextObject;
  }

  const token = context.tokens.issue({
    hold,
    stateMachineArn: context.stateMachineArn,
  });

  return simStatesTokenContext(context.contextObject, token);
}

/**
 * Ask for the task's work, and end the attempt where that is all it waits for.
 *
 * Work that could not be asked for ends the attempt whatever it waits for.
 */
async function startWork(
  state: SimStatesTaskState,
  payload: JSONValue,
  hold: SimStatesTaskHold,
  context: SimStatesStateContext,
): Promise<void> {
  try {
    const result = await context.tasks.invoke({
      stateName: context.stateName,
      target: state.target,
      payload,
      hold,
      roleArn: context.roleArn,
      stateMachineArn: context.stateMachineArn,
    });

    if (state.target.waitsFor === "response") {
      await hold.settle({ kind: "answered", result });
    }
  } catch (error) {
    await hold.settle({ ...simStatesFailureFrom(error), kind: "failed" });
  }
}
