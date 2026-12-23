import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { simStatesAuthorizeRequest } from "./command/authorize/sim-step-functions-authorize-request.js";
import { SimStepFunctionsAuthorizer } from "./command/authorize/sim-step-functions-authorizer.js";
import { SimStatesExecutionDescribe } from "./command/execution/sim-states-execution-describe.js";
import { SimStatesExecutionList } from "./command/execution/sim-states-execution-list.js";
import { SimStatesExecutionStart } from "./command/execution/sim-states-execution-start.js";
import { SimStatesExecutionStop } from "./command/execution/sim-states-execution-stop.js";
import type * as simStatesCommands from "./command/sim-step-functions-command.types.js";
import type { SimStepFunctionsRequestOptions } from "./command/sim-step-functions-request-options.js";
import { SimStatesTaskTokenCommands } from "./command/task/sim-states-task-token-commands.js";
import { SimStatesTaskTokenLookup } from "./command/task/sim-states-task-token-lookup.js";
import type { SimStatesDefinitionStore } from "./definition/store/sim-states-definition-store.js";
import { SimStatesExecutionStore } from "./execution/sim-states-execution-store.js";
import type { SimStatesExecution } from "./execution/sim-states-execution.js";
import { simStatesTagConditionIam } from "./machine/sim-state-machine-resource-tags.js";
import { SimStateMachineStore } from "./machine/sim-state-machine-store.js";
import { SimStepFunctionsInspection } from "./sim-step-functions-inspection.js";
import { SimStatesTaskTokens } from "./task/hold/sim-states-task-tokens.js";
import { SimStatesNoTaskTargets } from "./task/sim-states-no-task-targets.js";
import type { SimStatesTaskTargets } from "./task/sim-states-task-invocation.js";

export interface SimStepFunctionsProperties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;

  /**
   * Where a `Task` state does its work. A simulated Step Functions built on
   * its own has nowhere to invoke, and says so at the first task.
   */
  readonly taskTargets?: SimStatesTaskTargets;

  /**
   * Where a `DefinitionS3Location` on a CloudFormation Resource is read from.
   * A simulated Step Functions built on its own has no bucket to read.
   */
  readonly definitions?: SimStatesDefinitionStore;
}

/**
 * The half of simulated Step Functions that runs executions.
 *
 * It holds the state machines and their executions, and handles the commands
 * that start, stop, read and answer an execution. `SimStepFunctions` adds the
 * commands for the state machines themselves.
 */
export abstract class SimStepFunctionsExecutions {
  protected readonly stateMachines = new SimStateMachineStore();
  protected readonly executions = new SimStatesExecutionStore();
  protected readonly accountRegionScope: SimAwsAccountRegionScope;
  protected readonly background: BackgroundScheduler;
  protected readonly authorizer: SimStepFunctionsAuthorizer;
  readonly #inspection = new SimStepFunctionsInspection(this.executions);
  readonly #executionStart: SimStatesExecutionStart;
  readonly #executionDescribe: SimStatesExecutionDescribe;
  readonly #executionStop: SimStatesExecutionStop;
  readonly #executionList: SimStatesExecutionList;
  readonly #taskTokens: SimStatesTaskTokenCommands;

  constructor(properties: SimStepFunctionsProperties) {
    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background = new BackgroundTasks(),
      taskTargets = new SimStatesNoTaskTargets(),
    } = properties;
    const { executions, stateMachines } = this;
    const tokens = new SimStatesTaskTokens();
    const authorizer = new SimStepFunctionsAuthorizer({
      iam: simStatesTagConditionIam(
        simIamInRegion(properties.iam, accountRegionScope.regionName),
        stateMachines,
      ),
      accountRegionScope,
    });

    this.accountRegionScope = accountRegionScope;
    this.background = background;
    this.authorizer = authorizer;
    this.#taskTokens = new SimStatesTaskTokenCommands(
      new SimStatesTaskTokenLookup({ tokens, authorizer }),
    );
    this.#executionStart = new SimStatesExecutionStart({
      stateMachines,
      executions,
      accountRegionScope,
      background,
      tasks: taskTargets,
      tokens,
    });
    this.#executionDescribe = new SimStatesExecutionDescribe(executions);
    this.#executionStop = new SimStatesExecutionStop({
      executions,
      background,
    });
    this.#executionList = new SimStatesExecutionList({
      stateMachines,
      executions,
    });
  }

  /**
   * Find an execution by ARN.
   *
   * This is the simulator's own accessor, as `findStateMachine` is.
   */
  findExecution(executionArn: string): SimStatesExecution | undefined {
    return this.executions.find(executionArn);
  }

  /**
   * What a test can read about the executions this service has run.
   */
  inspection(): SimStepFunctionsInspection {
    return this.#inspection;
  }

  /** Handle a StartExecution Command from the SDK. */
  async startExecution(
    command: simStatesCommands.SimStartExecutionCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimStartExecutionCommandOutput> {
    await this.background.sequence();
    this.allow("StartExecution", command.input.stateMachineArn, options);

    const started = this.#executionStart.handle(command);

    // The walk was scheduled rather than run. Yielding here lets an execution
    // with nothing to wait for finish before the caller reads it back, which
    // is what a test asserting straight after StartExecution expects.
    await this.background.sequence();

    return started;
  }

  /** Handle a DescribeExecution Command from the SDK. */
  async describeExecution(
    command: simStatesCommands.SimDescribeExecutionCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimDescribeExecutionCommandOutput> {
    await this.background.sequence();
    this.allow("DescribeExecution", command.input.executionArn, options);
    return this.#executionDescribe.handle(command);
  }

  /** Handle a StopExecution Command from the SDK. */
  async stopExecution(
    command: simStatesCommands.SimStopExecutionCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimStopExecutionCommandOutput> {
    await this.background.sequence();
    this.allow("StopExecution", command.input.executionArn, options);
    return await this.#executionStop.handle(command);
  }

  /** Handle a ListExecutions Command from the SDK. */
  async listExecutions(
    command: simStatesCommands.SimListExecutionsCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimListExecutionsCommandOutput> {
    await this.background.sequence();
    this.allow("ListExecutions", command.input.stateMachineArn, options);
    return this.#executionList.handle(command);
  }

  /** Handle a SendTaskSuccess Command from the SDK. */
  async sendTaskSuccess(
    command: simStatesCommands.SimSendTaskSuccessCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimSendTaskCommandOutput> {
    await this.background.sequence();
    return await this.#taskTokens.success(command, options);
  }

  /** Handle a SendTaskFailure Command from the SDK. */
  async sendTaskFailure(
    command: simStatesCommands.SimSendTaskFailureCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimSendTaskCommandOutput> {
    await this.background.sequence();
    return await this.#taskTokens.failure(command, options);
  }

  /** Handle a SendTaskHeartbeat Command from the SDK. */
  async sendTaskHeartbeat(
    command: simStatesCommands.SimSendTaskHeartbeatCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimSendTaskCommandOutput> {
    await this.background.sequence();
    return this.#taskTokens.heartbeat(command, options);
  }

  /**
   * Ensure the caller may perform a Step Functions operation on the resource
   * a request names.
   */
  protected allow(
    operation: string,
    resource: string | undefined,
    options: SimStepFunctionsRequestOptions | undefined,
  ): void {
    simStatesAuthorizeRequest(
      this.authorizer,
      `states:${operation}`,
      resource,
      options,
    );
  }
}
