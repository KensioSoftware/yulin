import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type * as simStatesCommands from "./command/sim-step-functions-command.types.js";
import { SimStateMachineCreate } from "./command/machine/sim-state-machine-create.js";
import { SimStateMachineReads } from "./command/machine/sim-state-machine-reads.js";
import { SimStateMachineDelete } from "./command/machine/sim-state-machine-delete.js";
import { SimStateMachineUpdate } from "./command/machine/sim-state-machine-update.js";
import { SimStateMachineTagCommands } from "./command/tag/sim-state-machine-tag-commands.js";
import type { SimStepFunctionsRequestOptions } from "./command/sim-step-functions-request-options.js";
import { SimStatesNoDefinitionStore } from "./definition/store/sim-states-definition-store.js";
import type { SimStateMachine } from "./machine/sim-state-machine.js";
import { SimStepFunctionsCfnResourceFactory } from "./cfn/sim-step-functions-cfn-resource-factory.js";
import { SimStepFunctionsSdkCommandRouter } from "./sdk/sim-step-functions-sdk-command-router.js";
import {
  SimStepFunctionsExecutions,
  type SimStepFunctionsProperties,
} from "./sim-step-functions-executions.js";

/**
 * Simulated Step Functions. Handles SDK commands. Emulates AWS behaviour and
 * state.
 *
 * A state machine's definition is checked when it is created, so an execution
 * walks a definition it can rely on. Every state type Amazon States Language
 * defines runs, and a definition using something unsimulated is refused by
 * name.
 *
 * Every operation here is decided by simulated IAM, and a policy reads a
 * state machine's tags as `aws:ResourceTag/<key>`.
 *
 * An execution runs on the simulation's background scheduler rather than in
 * the `StartExecution` call. An execution with nothing to wait for settles
 * before the caller sees it. A failing execution records the failure and never
 * raises out of the scheduler, following the way simulated EventBridge records
 * a delivery it could not make.
 */
export class SimStepFunctions extends SimStepFunctionsExecutions {
  readonly #machineReads: SimStateMachineReads;
  readonly #machineUpdate: SimStateMachineUpdate;
  readonly #machineDelete: SimStateMachineDelete;
  readonly #machineCreate: SimStateMachineCreate;
  readonly #tagCommands: SimStateMachineTagCommands;
  readonly #sdkRouter = new SimStepFunctionsSdkCommandRouter(this);
  readonly #cfnFactory: SimStepFunctionsCfnResourceFactory;

  constructor(properties: SimStepFunctionsProperties = {}) {
    super(properties);

    const {
      accountRegionScope,
      authorizer,
      background,
      executions,
      stateMachines,
    } = this;

    this.#tagCommands = new SimStateMachineTagCommands({
      stateMachines,
      authorizer,
    });
    this.#cfnFactory = new SimStepFunctionsCfnResourceFactory({
      stepFunctions: this,
      definitions: properties.definitions ?? new SimStatesNoDefinitionStore(),
    });
    this.#machineReads = new SimStateMachineReads(stateMachines);
    this.#machineUpdate = new SimStateMachineUpdate({
      stateMachines,
      background,
    });
    this.#machineDelete = new SimStateMachineDelete({
      stateMachines,
      authorizer,
      executions,
    });
    this.#machineCreate = new SimStateMachineCreate({
      stateMachines,
      authorizer,
      accountRegionScope,
      background,
    });
  }

  /**
   * Find a state machine by name.
   *
   * This is the simulator's own accessor, for tests seeding or inspecting
   * state machines without going through a Command.
   */
  findStateMachine(name: string): SimStateMachine | undefined {
    return this.stateMachines.findByName(name);
  }

  /** Handle a CreateStateMachine Command from the SDK. */
  async createStateMachine(
    command: simStatesCommands.SimCreateStateMachineCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimCreateStateMachineCommandOutput> {
    await this.background.sequence();
    return this.#machineCreate.handle(command, options);
  }

  /** Handle a DescribeStateMachine Command from the SDK. */
  async describeStateMachine(
    command: simStatesCommands.SimDescribeStateMachineCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimDescribeStateMachineCommandOutput> {
    await this.background.sequence();
    this.allow("DescribeStateMachine", command.input.stateMachineArn, options);
    return this.#machineReads.describe(command);
  }

  /** Handle an UpdateStateMachine Command from the SDK. */
  async updateStateMachine(
    command: simStatesCommands.SimUpdateStateMachineCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimUpdateStateMachineCommandOutput> {
    await this.background.sequence();
    this.allow("UpdateStateMachine", command.input.stateMachineArn, options);
    return this.#machineUpdate.handle(command);
  }

  /** Handle a DeleteStateMachine Command from the SDK. */
  async deleteStateMachine(
    command: simStatesCommands.SimDeleteStateMachineCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimDeleteStateMachineCommandOutput> {
    await this.background.sequence();
    return this.#machineDelete.handle(command, options);
  }

  /** Handle a ListStateMachines Command from the SDK. */
  async listStateMachines(
    command: simStatesCommands.SimListStateMachinesCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimListStateMachinesCommandOutput> {
    await this.background.sequence();
    this.allow("ListStateMachines", "*", options);
    return this.#machineReads.list(command);
  }

  /** Handle a TagResource Command from the SDK. */
  async tagResource(
    command: simStatesCommands.SimTagResourceCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimTagResourceCommandOutput> {
    await this.background.sequence();
    return this.#tagCommands.tagResource(command, options);
  }

  /** Handle an UntagResource Command from the SDK. */
  async untagResource(
    command: simStatesCommands.SimUntagResourceCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimUntagResourceCommandOutput> {
    await this.background.sequence();
    return this.#tagCommands.untagResource(command, options);
  }

  /** Handle a ListTagsForResource Command from the SDK. */
  async listTagsForResource(
    command: simStatesCommands.SimListTagsForResourceCommand,
    options?: SimStepFunctionsRequestOptions,
  ): Promise<simStatesCommands.SimListTagsForResourceCommandOutput> {
    await this.background.sequence();
    this.allow("ListTagsForResource", command.input.resourceArn, options);
    return this.#tagCommands.listTagsForResource(command);
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.#sdkRouter;
  }

  /**
   * Get this service's CloudFormation Resource factory.
   */
  cfnResourceFactory(): SimStepFunctionsCfnResourceFactory {
    return this.#cfnFactory;
  }
}
