import type { SimStatesExecutionStatus } from "../../execution/sim-states-execution-status.js";

export interface SimStartExecutionCommandInput {
  readonly stateMachineArn?: string;
  readonly name?: string;
  readonly input?: string;
}

export interface SimStartExecutionCommand {
  readonly input: SimStartExecutionCommandInput;
}

export interface SimStartExecutionCommandOutput {
  readonly executionArn: string;
  readonly startDate: Date;
}

export interface SimDescribeExecutionCommandInput {
  readonly executionArn?: string;
}

export interface SimDescribeExecutionCommand {
  readonly input: SimDescribeExecutionCommandInput;
}

export interface SimDescribeExecutionCommandOutput {
  readonly executionArn: string;
  readonly stateMachineArn: string;
  readonly name: string;
  readonly status: SimStatesExecutionStatus;
  readonly startDate: Date;
  readonly stopDate?: Date;
  readonly input: string;
  readonly output?: string;
  readonly error?: string;
  readonly cause?: string;
}

export interface SimStopExecutionCommandInput {
  readonly executionArn?: string | undefined;
  readonly error?: string | undefined;
  readonly cause?: string | undefined;
}

export interface SimStopExecutionCommand {
  readonly input: SimStopExecutionCommandInput;
}

export interface SimStopExecutionCommandOutput {
  readonly stopDate: Date;
}

export interface SimListExecutionsCommandInput {
  readonly stateMachineArn?: string | undefined;
  readonly statusFilter?: string | undefined;
  readonly maxResults?: number | undefined;
  readonly nextToken?: string | undefined;
}

export interface SimListExecutionsCommand {
  readonly input: SimListExecutionsCommandInput;
}

export interface SimExecutionListItem {
  readonly executionArn: string;
  readonly stateMachineArn: string;
  readonly name: string;
  readonly status: SimStatesExecutionStatus;
  readonly startDate: Date;
  readonly stopDate?: Date;
}

export interface SimListExecutionsCommandOutput {
  readonly executions: readonly SimExecutionListItem[];
  readonly nextToken?: string;
}
