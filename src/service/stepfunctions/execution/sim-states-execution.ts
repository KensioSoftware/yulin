import type { JSONValue } from "../../../util/type-guard/json.js";
import {
  type SimStatesExecutionEnd,
  SimStatesExecutionEnding,
} from "./sim-states-execution-ending.js";
import { SimStatesExecutionJournal } from "./sim-states-execution-journal.js";
import type { SimStatesExecutionStatus } from "./sim-states-execution-status.js";
import type { SimStatesRunRecord } from "./sim-states-run-record.js";

interface SimStatesExecutionProperties {
  readonly arn: string;
  readonly name: string;
  readonly stateMachineArn: string;
  readonly input: JSONValue;
  readonly startDate: Date;
}

/**
 * One run of a state machine.
 *
 * An execution holds what it has done as well as where it got to, because the
 * states it visited and the attempts it made at them are what a test asserts
 * on. Real Step Functions keeps the same record and answers it through
 * `GetExecutionHistory`.
 */
export class SimStatesExecution
  extends SimStatesExecutionJournal
  implements SimStatesRunRecord
{
  readonly arn: string;
  readonly name: string;
  readonly stateMachineArn: string;
  readonly input: JSONValue;
  readonly startDate: Date;

  /**
   * How the execution ends, and who is told when it does.
   */
  readonly ending = new SimStatesExecutionEnding();

  constructor(properties: SimStatesExecutionProperties) {
    super();
    this.arn = properties.arn;
    this.name = properties.name;
    this.stateMachineArn = properties.stateMachineArn;
    this.input = properties.input;
    this.startDate = properties.startDate;
  }

  get status(): SimStatesExecutionStatus {
    return this.ending.end?.status ?? "RUNNING";
  }

  get output(): JSONValue | undefined {
    return this.ending.end?.output;
  }

  get error(): string | undefined {
    return this.ending.end?.error;
  }

  get cause(): string | undefined {
    return this.ending.end?.cause;
  }

  get stopDate(): Date | undefined {
    return this.ending.end?.at;
  }

  /**
   * Whether the execution is over, so nothing more of it should run.
   */
  get stopped(): boolean {
    return this.ending.end !== undefined;
  }

  /**
   * End the execution with the value its last state produced.
   */
  succeed(output: JSONValue, at: Date): void {
    this.ending.take({ status: "SUCCEEDED", at, output });
  }

  /**
   * End the execution with the error that stopped it.
   *
   * Nothing is thrown from here. An execution failing is as often the thing a
   * test is asserting on as it is a fault, and advancing the clock past a
   * failure elsewhere in the same test would otherwise raise from that
   * caller's `advanceBy`.
   */
  fail(error: string, cause: string | undefined, at: Date): void {
    this.ending.take({ status: "FAILED", at, error, cause });
  }

  /**
   * End the execution before its states have finished, and give up on whatever
   * it was in the middle of.
   */
  cutShort(end: SimStatesExecutionEnd): void {
    if (this.ending.take(end)) {
      this.underWay.abandon();
    }
  }
}
